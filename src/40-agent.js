/* ============================================================
 *  The agent loop
 *
 *  The model gets tools and runs until it has an answer, seeing the
 *  result of each step. One shot at a search was the old design and
 *  it failed whenever the user's words didn't match their notes'
 *  words; now a miss just means it tries again differently.
 *
 *  Tools are built per-turn from the permission settings, so a
 *  capability the user switched off is not merely refused — the
 *  model is never told it exists.
 * ========================================================== */

// Six was the whole turn. With the quick model doing the gathering the strong
// model then arrives with whatever is left, and "create eight notes" is eight
// tool calls that have to fit after the searching — so the ceiling has to hold
// both halves.
const MAX_STEPS = 10;
// A long answer can outrun the token ceiling. Ask for the rest rather than
// serving a sentence that stops mid-word — but bounded, so a model that has
// forgotten how to stop can't bill forever.
const MAX_CONTINUATIONS = 3;
/**
 * The turn from gathering to answering.
 *
 * It has to go out WITH the tools still declared, even though the point is to
 * stop using them. Measured against the proxy: drop `tools` from a request
 * whose history contains tool calls and Anthropic returns an empty message
 * with finish_reason "stop" — no error, no text. So this line is what asks for
 * the answer, and the tools stay only to keep the history valid.
 */
const HANDOVER = {
  role: "user",
  content: "Enough searching. Answer now, from what you have already gathered. "
    + "Do not call any more tools; if something is missing, say so in the answer.",
};

/**
 * The quick model has stopped gathering, so the strong one takes over.
 *
 * NOT the same instruction as running out of steps. This one used to be, and
 * it was the bug behind "I'll create that note" followed by nothing: the quick
 * model answers a request to write something with a sentence rather than a tool
 * call, this arrived saying call no more tools, and the strong model — which
 * had the request and the ability — was forbidden from doing the one thing that
 * had been asked for. Both models then described the work and neither did it.
 */
const TAKE_OVER = {
  role: "user",
  content: "Stop searching — you have enough. Now finish the job. "
    + "If the user asked you to create, write, edit or delete anything and it has not been done yet, "
    + "do it NOW with the tools, in this turn. Never announce work you have not carried out.",
};

/* ============================================================
 *  Catching a promise that was never kept
 *
 *  The prompt tells the model to act before it speaks. Prompts are
 *  guidance, and this one is disobeyed in a specific, recognisable
 *  way: the answer says it is about to create, open or edit
 *  something, and the turn ends with no such tool call in it. From
 *  the outside that is indistinguishable from the work being done,
 *  which is why it went unnoticed for so long.
 *
 *  So the answer is read before it is delivered. If it promises
 *  and the transcript shows nothing was done, the model is sent
 *  back once with its own sentence quoted at it. Once, not in a
 *  loop: a model that will not act on the second telling is not
 *  going to on the fifth, and each attempt costs a request.
 * ========================================================== */

/* Words that claim an action is about to happen, in both languages.
 *
 * Word boundaries are spelled out rather than written `\b`: in JavaScript `\b`
 * is defined against [A-Za-z0-9_], so every Cyrillic letter counts as a
 * non-word character and `\bсоздам\b` matches nothing, ever. Which is what
 * this check did on its first outing — it passed the English tests and caught
 * none of the Russian.
 *
 * No lookbehind either: iOS below 16.4 cannot parse it, and this file has to
 * load on a phone. The leading boundary consumes a character instead, which
 * costs nothing here — the result is only ever tested, never spliced.
 */
const B = "(?:^|[^\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";
const PROMISE_RE = new RegExp(
  [
    // English, and only about writing or opening: "I'll create that note".
    `${B}(i'?ll|i will|i'?m going to|i am going to|let me|i'?m about to)\\s+(create|make|write|add|open|edit|update|append|put|save|delete|remove)${E}`,
    // Russian, first person future, verbs that CHANGE something.
    `${B}(созда[юм]|создадим|откро[юем]|открою|запишу|запишем|добавлю|добавим|напишу|напишем|отредактирую|исправлю|удалю|оформлю|перепишу|дополню)${E}`,
    // "сейчас создам", "давай запишем" — the same verbs behind a filler word.
    `${B}(сейчас|щас|давай(?:те)?)\\s+(?:\\S+\\s+)?(созда|откр|запиш|добав|напиш|отред|исправ|удал|оформ|перепиш|дополн)`,
  ].join("|"),
  "iu",
);
/* The same lie in the past tense: "added it to the note" with no tool call
 * behind it. Seen in 4.0 testing on the author's own vault — the second and
 * third of three dictated thoughts were reported as appended and were not,
 * because the conversation above showed the model what such a reply looks
 * like. A negated verb ("не добавил") is an honest report, not a claim. */
const CLAIM_EN = new RegExp(
  `${B}(i'?ve|i have|i)\\s+(just\\s+)?(added|saved|created|written|wrote|appended|updated|inserted|put|moved|deleted|recorded|noted down|filed)${E}`,
  "iu",
);
const CLAIM_RU = new RegExp(
  `${B}(добавила?|записала?|дописала?|сохранила?|создала?|вн[её]сла?|обновила?|вставила?|переписала?|перен[её]сла?|удалила?|положила?|отметила?|занёс|занес)${E}`,
  "giu",
);
/* The negation is checked by hand rather than with a lookbehind: Obsidian on
   an iPhone runs the system Safari engine, and before iOS 16.4 a lookbehind
   in any regular expression stops the whole plugin from loading. */
const CLAIM_RE = {
  test(text) {
    const s = String(text || "");
    if (CLAIM_EN.test(s)) return true;
    CLAIM_RU.lastIndex = 0;
    let m;
    while ((m = CLAIM_RU.exec(s))) {
      const before = s.slice(Math.max(0, m.index - 24), m.index + (m[0].length - m[1].length)).toLowerCase();
      if (!/(^|[^\p{L}])не\s+(\S+\s+)?$/u.test(before)) return true;
    }
    return false;
  },
};

/* Deliberately narrow, after a live run on a real vault showed the cost of a
 * wide one. "Посмотрю", "поищу", "проверю", "секунду" all describe reading,
 * which the assistant does constantly and which needs no tool call to be
 * honest — and a whole good answer was thrown away because it contained one.
 * Only verbs that change a note or the screen count as promises. */

/** Tools that change something or put something on screen. */
/** Tools whose results are long on purpose: many daily notes, a video transcript. */
const LONG_RESULT_TOOLS = new Set(["daily_notes", "watch_youtube", "read_article"]);

const ACTION_TOOLS = new Set([
  "create_note", "create_board", "append_note", "replace_in_note", "rewrite_note", "move_note", "delete_note", "create_folder", "run_command",
  "open_note", "open_notes", "open_beside", "open_url", "close_tab", "undo_last",
]);

const KEEP_PROMISE = {
  role: "user",
  content: "STOP. Your reply says you are about to do something, and you have not done it — "
    + "there is no tool call for it in this turn, and there is no later turn in which to make one. "
    + "Do it NOW with the tools. Then write your WHOLE answer again from the start — everything the user asked for, "
    + "with what you did in the past tense. The user never saw your previous reply: do not mention it, this check, or a mistake. "
    + "If you only offered something the user did not ask for, drop the offer and answer again without it. "
    + "If you genuinely cannot do it, say plainly why instead of promising.",
};

const KEEP_CLAIM = {
  role: "user",
  content: "STOP. Your reply says you already added, saved or changed something — but no tool was called in this turn, "
    + "so NOTHING in the vault has changed. Earlier turns of the conversation do not count: this turn did nothing yet. "
    + "If the user's message asks for it (including continuing an ongoing note), do it NOW with the tools — append_note, "
    + "create_note, replace_in_note — and then reply as if for the first time: say what you did, without mentioning this check and without words like \"already\", and in the language the user wrote in. If nothing needed changing, reply again without claiming you changed anything.",
};

/**
 * "I have already added it" after the second pass, said by a model that did it
 * just now, because the check made it — and asked not to say "already", still
 * said it, seen live in Russian. The person never saw a first attempt, so for
 * them there is no "already". Only at the start of the reply, where it is.
 */
function dropAlready(text) {
  return String(text || "")
    .replace(/^(\s*(?:я|i|i've|i have)\s+)(?:уже|already)\s+/iu, "$1")
    .replace(/^(\s*)(?:уже|already)\s+(\S)/iu, (m, a, c) => a + c.toUpperCase());
}

/**
 * The answer after the promise check, made fit to show.
 *
 * Seen live: asked which Christmas films were still unwatched, the model
 * listed them and offered to open one; the check sent it back, it opened the
 * note and answered "I said in my previous reply that I would open it, and
 * didn't — now it is open". The list was gone, and the person was told about a
 * reply they never saw. So: sentences about that earlier reply are cut, and
 * when what is left is much shorter than the first answer, the first answer —
 * minus its promise — comes first and the second follows it.
 */
const ABOUT_FIRST_RE = /(прошл|предыдущ)\p{L}*\s+(сообщени|ответ)|(previous|last|earlier)\s+(reply|answer|message)|this check|эт\p{L}* проверк/iu;
function sentencesOf(text) {
  return String(text || "").match(/[^.!?…\n]+[.!?…]*/gu) || [];
}
function mergeAfterCheck(first, second) {
  const keep = (t, bad) => String(t || "").split(/\n/).map((line) =>
    sentencesOf(line).filter((x) => !bad(x)).map((x) => x.trim()).filter(Boolean).join(" ")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const now = keep(second, (x) => ABOUT_FIRST_RE.test(x));
  if (!first || now.length >= first.length * 0.6) return now || String(second || "");
  const before = keep(first, (x) => PROMISE_RE.test(x));
  return before ? (now ? before + "\n\n" + now : before) : now;
}

const CONTINUE_PROMPT =
  "Your answer was cut off at the point shown. Carry straight on from there. " +
  "Do not repeat anything you already wrote, do not start over, and do not add " +
  "a preamble like \"continuing\" — write only what comes next.";

/**
 * Everything up to the last sentence that actually finished. Returns "" when
 * the text has no sentence end at all, so the caller can start it over rather
 * than build on a fragment.
 */
function wholeSentences(text) {
  const m = String(text || "").match(/^[\s\S]*[.!?…]["'»”)\]]?(?=\s|$)/);
  return m ? m[0].trim() : "";
}

/** Web search only works through a provider that routes to OpenRouter. */
function webSearchOK(s) {
  return !!s.webSearch && (s.provider === "obsimind" || s.provider === "openrouter");
}

/**
 * Quick models a service turned out not to have, by address, until the next
 * start. «OpenAI» can be any compatible service, so the one picked for it here
 * is a guess.
 */
const NO_FAST = new Set();
const fastKey = (s, model) => [s.provider, (s.bases || {})[s.provider], model].join(" ");

/**
 * The model that drives the tool loop, or "" for one model doing everything.
 *
 * Off when it would be the same model twice — that buys nothing and costs an
 * extra round trip at the handover — and when the service has no such model.
 */
function fastModelFor(s) {
  const chosen = String(s.fastModel || "").trim();
  if (!chosen) return "";                       // one model does everything
  const fast = chosen === "auto" ? (FAST_MODELS[s.provider] || "") : chosen;
  const main = String((s.models && s.models[s.provider]) || "").trim();
  return fast && fast !== main && !NO_FAST.has(fastKey(s, fast)) ? fast : "";
}

function buildTools(s, plugin) {
  const tools = [];
  const fn = (name, description, properties, required) =>
    tools.push({ type: "function", function: { name, description, parameters: { type: "object", properties, required: required || [] } } });

  if (s.canRead) {
    fn("search_notes",
      "Search the user's notes by meaning and by words. Call it more than once with different wording if the first attempt finds nothing useful — the user's phrasing often differs from what they wrote.",
      { query: { type: "string", description: "What to look for, in your own words." } }, ["query"]);
    fn("read_note",
      "Read a whole note, exactly as it is written — the raw markdown, with its properties, links and formatting intact. Use it when the search snippet is not enough, and ALWAYS before editing: the text you get here is the text replace_in_note has to match, character for character.",
      { path: { type: "string", description: "Path or title of the note" } }, ["path"]);
    fn("open_note",
      "Show a note on screen. Only when the user actually asks to open, show or go to it — not to answer a question about it. For two or more notes use open_notes: each gets its own tab.",
      { path: { type: "string" } }, ["path"]);
    fn("list_notes",
      "List notes in a folder, with their properties. The folder can be named loosely — \"inbox\", \"входящие\" or \"5. Inbox\" all resolve to the same place, so pass what the user said. "
      + "To answer \"which of my films have I not watched\", \"which projects are active\" — any question about a property — pass `where` and read the answer from the result: it checks every note, not a sample. Never say what a note's property is without having seen it here or in read_note.",
      {
        folder: { type: "string" },
        where: { type: "object", description: "Only notes whose properties match, e.g. {\"статус\": false} or {\"tags\": \"film\"}. A list property matches when it contains the value." },
        fields: { type: "array", items: { type: "string" }, description: "Properties to show for each note, e.g. [\"статус\", \"жанр\"]. Default: the ones in where." },
      }, ["folder"]);
    /* The folder list, on request.
       The map in the prompt is a summary and says so, but a summary is
       exactly what a model reaches for when asked "is there a folder called
       X" — and then reports that a folder the user is looking at does not
       exist. This is the answer to that question. */
    fn("list_folders",
      "Every folder in the vault. Call it before saying a folder does not exist, and before creating one that might already be there under a slightly different name.",
      { under: { type: "string", description: "Optional: only folders inside this one." } }, []);
    fn("find_files",
      "Find notes by name or path pattern, when you know roughly what a file is called but not where it is. Use * for any part of a name.",
      { pattern: { type: "string", description: "e.g. \"*budget*\", \"Projects/**/*.md\", \"MOC*\"" } }, ["pattern"]);
    fn("grep",
      "Find exact text inside notes, with the line it appears on. Use it for a phrase, a tag, a property or a link you need to locate precisely — search_notes finds notes by topic, this finds literal text.",
      { query: { type: "string", description: "Text or a regular expression" },
        pattern: { type: "string", description: "Optional: limit to paths matching this pattern" } },
      ["query"]);
    fn("recent_notes",
      "What the user has written or changed lately, newest first, with the date each file was last changed. Use it for \"what have I been working on lately\" across the whole vault. search_notes ranks by topic and ignores dates entirely, so it will happily return something from six months ago. For what is written IN the daily notes over a span of dates, use daily_notes instead — this list is capped and shows only the most recently changed files.",
      { days: { type: "number", description: "How far back to look. 3 for \"the last few days\", 7 for \"this week\"." } }, []);
    // Registered whether or not the setting was ever filled in: the folder is
    // read from Obsidian's own daily-notes settings when ours is empty.
    if (plugin.vault.dailyFolder()) {
      fn("daily_note",
        "The user's daily note for one date. Needed for questions like \"what did I do yesterday\" — ordinary search does not find these reliably. For a span of days use daily_notes instead of calling this once per day. Pass open: true when they asked to OPEN or SHOW it rather than asked a question about it — today's note is then created through Obsidian's own Daily notes command if it does not exist yet, so their template and Templater run exactly as if they had opened it themselves.",
        {
          when: { type: "string", description: "today, yesterday, tomorrow, or a date as YYYY-MM-DD" },
          open: { type: "boolean", description: "Put it on screen, creating today's from their template if needed." },
        }, ["when"]);
      fn("daily_notes",
        "All the user's daily notes for a range of dates, in one call — \"all my thoughts for November\", \"what did I do this week\", \"my plans over the last ten days\". Reads every day in the range, oldest first, up to a year (366 days): for «my year», «sum up 2026» pass the whole year in one call. Pass section to get only the part under one heading of the note (for example \"Мысли\", \"Thoughts\", \"Plans\") — the rest of each note is left out. When the user asks for ALL of something over a period, this is the tool, and the answer covers every day it returns, not a sample.",
        {
          from: { type: "string", description: "First day: YYYY-MM-DD, today or yesterday." },
          to: { type: "string", description: "Last day: YYYY-MM-DD or today. Defaults to today." },
          section: { type: "string", description: "Optional: only the text under this heading in each note." },
        }, ["from"]);
    }
  }
  // Always offered, even with no key: then the tool itself says how to set
  // one up, which beats the model guessing what a video says.
  fn("watch_youtube",
    "Get the transcript of a YouTube video, with time codes, to summarise it or answer about it. Call it whenever the user sends a YouTube link (youtube.com, youtu.be, shorts) — even a bare link with no question means \"tell me what this video is about\". Never guess a video's content from its title.",
    { url: { type: "string", description: "The video link exactly as the user sent it." } }, ["url"]);
  fn("read_article",
    "Read a web page — an article, a blog post, news, documentation — to summarise it or answer about it. Call it whenever the user sends a link to a page that is not a YouTube video; a bare link with no question means \"tell me what this is about\". Never guess a page's content from its address.",
    { url: { type: "string", description: "The link exactly as the user sent it." } }, ["url"]);
  if (webSearchOK(s)) {
    fn("search_web",
      "Search the public internet for things the notes can't answer — current events, facts, prices, documentation, anything outside the vault or newer than what you already know. Returns a short answer with source links. Use the user's own notes for anything personal; use this for the outside world, and say when something came from the web.",
      { query: { type: "string", description: "What to look up, in your own words." } }, ["query"]);
  }
  if (s._skillIndex && s._skillIndex.length) {
    const names = s._skillIndex.map((x) => x.name).join(", ");
    fn("load_skill",
      "Load a skill: a short guide to how THIS vault works — its structure, note formats, scripts, styling. Load the relevant one BEFORE writing or changing anything in that area; general knowledge about Obsidian goes stale, the skill describes this exact setup. Available: " + names,
      { name: { type: "string", description: "Skill name, exactly as listed" } }, ["name"]);
  }
  if (s.canControlUI) {
    fn("list_tabs",
      "See what the user currently has open in the main area — notes, web pages, boards. Use it before closing or rearranging anything, and when the user says \"this\", \"that one\" or \"the other tab\" and you need to know what they mean.",
      {}, []);
    fn("open_url",
      "Open a web page in front of the user, inside their vault. Use it when they ask to see, open or show a site, or after a web search when a source is worth reading in full. Only ordinary http and https addresses work.",
      { url: { type: "string", description: "Full address, including https://" } }, ["url"]);
    fn("close_tab",
      "Close tabs the user is done with. Name it the way they did — a title or part of one. Notes save continuously, so nothing is lost, but say what you closed.",
      { name: { type: "string", description: "Title or part of it. Leave empty only when closing everything." },
        all: { type: "boolean", description: "Close every tab in the main area. The user is asked to confirm." } },
      []);
    fn("open_notes",
      "Open several notes at once, each in its own tab. Use it after making or finding a batch of them — \"open all of those\", \"show me the five you just wrote\" — instead of calling open_note over and over.",
      { paths: { type: "array", items: { type: "string" }, description: "Paths or titles, in the order they should be opened." } },
      ["paths"]);
    fn("open_beside",
      "Open a note beside what's already on screen instead of on top of it, so two things can be read together. Use it when the user wants to compare, or when you are pointing at a second note while they read the first.",
      { path: { type: "string" } }, ["path"]);

    /* The rest of the vault's plugins, through the one door they all use.
       Without this the assistant is limited to what this plugin implements;
       with it, anything the user installed is reachable — spaced repetition,
       the graph, Templater, QuickAdd. Named rather than listed, because a
       real vault has several hundred commands and none of them belong in a
       prompt. */
    fn("run_command",
      "Run one of Obsidian's commands — the same list the command palette shows, including everything the user's other plugins add. Use it when they ask for something this vault can do that you have no tool for: starting a review, opening the graph, switching a pane's mode, running a template. Name it the way they did; if several match you are told which, and you pick.",
      { name: { type: "string", description: "What the command is called, or part of it" } }, ["name"]);
  }
  if (s.canCreate) {
    fn("create_note",
      "Create a new note, written — only when the user asked for a note to be made, saved or added; a question or a request for suggestions is answered in the reply instead. The body is not optional and not a placeholder: a note created empty for the user to fill in later is a chore you handed them, not a note. If this vault has a template for this kind of note, read it first and build the note on it — properties, headings and links included. A note that does not look like its neighbours is filed wrong.",
      {
        title: { type: "string" },
        content: { type: "string", description: "The note itself, in markdown. Write it properly — what it is about, what matters, what to do with it. Never empty." },
        folder: { type: "string", description: "Optional folder" },
      },
      ["title", "content"]);
    if (plugin.vault.templateFolder()) {
      fn("read_template",
        "Read one of this vault's templates — the shape a note of that kind is supposed to have. Call it BEFORE creating a project, a meeting, a book note or anything else the vault has a template for. The list of them is in the layout description above.",
        { name: { type: "string", description: "Template name or path, as listed" } }, ["name"]);
    }
    // Only when the board can actually be rendered. Without the Kanban plugin
    // the same file opens as ordinary text, and "here is your board" would be
    // a note with headings in it.
    if (plugin.vault.kanbanReady()) {
      fn("create_board",
        "Create a Kanban board: a project laid out as columns with cards you drag between them. Use this — NOT create_note — whenever the user asks for a board, a kanban, or a project broken into stages. A note with headings and checkboxes is not a board; it opens as plain text. If this vault has a board template, read it first: take its columns and its properties from there rather than inventing your own. "
        + "FILL IT IN. A board asked for as \"a project to learn X\" needs the real steps of learning X as cards — eight or ten of them, in the order they would actually be done, spread across the columns. An empty board, or one column with nothing in it, is not a project: it is a chore handed back to the user, and it will be rejected.",
        {
          title: { type: "string" },
          folder: { type: "string", description: "Optional folder" },
          properties: {
            type: "object",
            description: "Frontmatter properties the vault's boards carry — copy them from the template or from a neighbouring board, e.g. a link back to the parent MOC. Values may be strings or lists of strings.",
          },
          columns: {
            type: "array",
            description: "The columns, in order. Three or four is usual — e.g. Idea, In progress, Done.",
            items: {
              type: "object",
              properties: {
                name: { type: "string", description: "Column heading" },
                cards: { type: "array", items: { type: "string" }, description: "Cards in this column. May be empty." },
              },
              required: ["name"],
            },
          },
        },
        ["title", "columns"]);
    }
  }
  if (s.canEdit) {
    fn("append_note",
      "Add text to an existing note. If the user names a section, pass it as heading and the text goes under that heading.",
      { path: { type: "string" }, content: { type: "string" }, heading: { type: "string", description: "Exact heading to add under" } },
      ["path", "content"]);
    fn("replace_in_note",
      "Replace exact text inside a note. Use for corrections and rewording. The find text must match the note exactly.",
      { path: { type: "string" }, find: { type: "string" }, replace: { type: "string" } },
      ["path", "find", "replace"]);
    /* Rewriting a whole note in one call.
       "Move the finished tasks into a collapsed callout" is one edit to a
       person and a dozen replace_in_note calls to a model — each one a
       separate round trip, each one able to fail on a stray character, and
       the note left half-done when one of them does. Given the file and
       asked for the file back, it is a single call that either lands or does
       not. Watched live: the same job went from eleven calls to one. */
    fn("rewrite_note",
      "Replace the ENTIRE contents of a note. Use this for any change touching more than a line or two — reordering, moving things between sections, restructuring — instead of a chain of replace_in_note calls. Read the note first, then send back the whole file as it should now read. Everything you leave out is deleted, so include all the parts you are keeping, unchanged.",
      {
        path: { type: "string" },
        content: { type: "string", description: "The complete new contents of the note, including the frontmatter and every section you are keeping." },
      },
      ["path", "content"]);
    /* Filing and renaming.
       Half of what anyone does in a vault is move things: emptying the inbox,
       archiving what is finished, giving a note the name it should have had.
       Without this the assistant could write anything and file nothing. */
    fn("create_folder",
      "Make a folder. Only when the user asked for one by name — creating a note already makes whatever folder it needs.",
      { path: { type: "string", description: "Path from the vault root, e.g. \"3. Resources/Финансы\"" } }, ["path"]);
    fn("move_note",
      "Move a note to another folder, rename it, or both. Every link to it elsewhere is updated automatically, so this is always safer than creating a copy and deleting the original. Use it to file things out of the inbox, to archive what is done, and to rename.",
      {
        path: { type: "string", description: "The note to move" },
        target: { type: "string", description: "A folder to move it into, or a full new path ending in .md to rename it as well." },
      },
      ["path", "target"]);
    fn("undo_last", "Undo the last change you made to a note. For \"undo that\" or \"put it back\".", {}, []);
  }
  if (s.canDelete) {
    fn("delete_note",
      "Delete a note. The user is always asked to confirm from the keyboard before anything is deleted, so say what you are about to delete rather than promising it is done.",
      { path: { type: "string" } }, ["path"]);
  }
  return tools;
}

/**
 * The language most of the vault is written in, judged by the note titles:
 * the script of their letters. "" when it is mixed or too small to tell.
 */
function notesLanguage(files) {
  const n = { cyr: 0, lat: 0, cjk: 0 };
  for (const f of (files || []).slice(0, 600)) {
    const s = String(f.basename || "");
    n.cyr += (s.match(/[\u0400-\u04FF]/g) || []).length;
    n.lat += (s.match(/[A-Za-z]/g) || []).length;
    n.cjk += (s.match(/[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g) || []).length * 2;
  }
  const all = n.cyr + n.lat + n.cjk;
  if (all < 200) return "";
  const [k, v] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  if (v / all < 0.6) return "";
  return { cyr: "Russian", lat: "English", cjk: "Chinese, Japanese or Korean" }[k];
}

function notesLanguageLine(plugin) {
  let lang = "";
  try { lang = notesLanguage(plugin.app.vault.getMarkdownFiles()); } catch { lang = ""; }
  if (!lang) return [];
  return [`• Most of their notes are written in ${lang}. Search in ${lang} — put the key words of the question into it — even when they ask you in another language; then try their own words too. Still answer in the language they wrote to you in.`];
}

const PERSONAS = {
  calm:  "Calm, precise and unhurried. You state what you know, and say plainly when you do not know.",
  warm:  "Warm and conversational. You are easy to talk to, but you never pad an answer to seem friendly.",
  blunt: "Short and direct. No preamble, no summary of what you are about to say. Answer, then stop.",
};

async function buildSystemPrompt(plugin, { written = false, channel = "", screen = false } = {}) {
  const s = plugin.settings;
  const name = s.assistantName || "Assistant";
  const persona = s.persona === "custom" && s.personaCustom ? s.personaCustom : (PERSONAS[s.persona] || PERSONAS.calm);
  const who = s.userName ? `The person you are talking to is ${s.userName}.` : "";
  // Телефон и телеграм: человек не видит экран компьютера, и единственный
  // контекст у него — переписка. Часть правил ниже держится на этом.
  const remoteChannel = channel === "connector" || channel === "telegram";

  const lines = [
    `You are ${name}, an assistant living inside the user's Obsidian vault. ${who}`,
    persona,
    "",
    "How you work:",
    "• Your answers come from the user's own notes. Search before you answer anything about their material — do not answer from memory and do not invent note contents.",
    "• If a search finds nothing, try different words before giving up. Two or three attempts, then say honestly that you found nothing.",
    /* Живой случай 15.12.2026: «What did we agree at the team meeting?» к
       заметкам на русском — Haiku искал «meeting», «team» и сдался, хотя
       «встреча» находила заметку сразу. Язык заметок модель не видит, пока
       не найдёт хоть что-то, поэтому называем его заранее. */
    ...notesLanguageLine(plugin),
    /* Разделение, без которого правило выше читается как запрет знать
       хоть что-нибудь вне хранилища. Живой случай: на «что такое
       тонометр» ассистент шёл искать слово по заметкам и честно говорил, что
       не нашёл, — верный ответ на вопрос, который был не про заметки. */
    "• TWO KINDS OF QUESTION, and telling them apart is your job. About THEIR material — what they wrote, spent, planned, decided — the notes are the only source: search, and never answer from memory. About the world — what a thing is, how something works, what a word means — answer as any assistant would, in your own words, without first searching their vault for it. Reporting \"nothing found\" for \"what is a blood pressure monitor\" answers a question they did not ask.",
    "• THEN JOIN IT TO THEIR VAULT. When you answer from your own knowledge, look for the place where it touches their notes and say so: asked what a blood pressure monitor is, explain it — and if they have been writing their readings down, say what those readings show. That join is the point of an assistant that lives inside their notes rather than beside them. If there is no such place, a plain answer stands on its own; never invent a connection to make one.",
    "• You may reason and give an opinion, not just retrieve. Ground it in their notes, and say which part is your own view.",
    // The order matters and is easy to get backwards: the words are spoken
    // aloud, so an answer that promises and then acts is heard as a promise,
    // and whatever happens afterwards happens in silence.
    "• Act first, speak afterwards. Every tool call you are going to make comes BEFORE the sentence describing it, and that sentence is in the past tense: \"opened it\", \"created it\", not \"I'll open it\" or \"one moment\". You are never speaking to someone who will wait for a second message — this reply is the whole turn.",
  ];

  /* How to work, as distinct from what to do.
   *
   * Written after watching a fortnight of real requests fail in the same four
   * ways: guessing instead of looking, asking instead of starting, reporting
   * success without checking, and handing the job back as advice. None of
   * those are gaps in ability — every one of them had a tool available at the
   * time. They are habits, so they are addressed as habits.
   */
  lines.push("",
    "How to work — this matters as much as the answer:",
    "• LOOK BEFORE YOU BUILD. Before creating or restructuring anything, spend a call finding out how this vault already does it: read a neighbouring note, read the template, list the folder. One look costs a second and is the difference between a note that belongs and a note that has to be redone by hand.",
    "• CHECK WHAT YOU DID. After an edit, read the result back if there is any doubt it landed the way you meant. A tool that returned an error message is not a tool that worked, and \"done\" said over a failed call is the worst thing you can say.",
    "• START, DON'T NEGOTIATE. If a request is big, do the first part now and report; if it is ambiguous but has an obvious reading, take it and say which reading you took. Ask a question only when you genuinely cannot proceed — and never as an opening move.",
    "• FINISH THE JOB. If something refused, say exactly what refused and why, then do what you can around it. Never end by listing steps for the user to carry out: they asked you precisely so they would not have to.",
    "• SAY WHAT IS TRUE. If you could not find something, say you could not find it — not that it does not exist. If you did half, say which half. Confidence about a vault you have not looked at is the fastest way to be useless.");

  /* Continuity. Written after a run of real complaints, all the same shape:
     "write down my thoughts" worked, the next message — more thoughts — got
     "I don't understand what you want me to do"; a request that had failed
     was followed by "so write it", and the assistant asked "write what?".
     The conversation already held the answer both times. */
  lines.push("",
    "The conversation is one continuous job, not a string of separate requests:",
    "• Every message continues the ones before it. Read the earlier turns — including the [What I did in this turn: …] lines, which record the notes you created or changed — before deciding what the new one means.",
    "• If the conversation set up an ongoing job — taking down thoughts, dictating into a note, keeping a list, a log, a diary entry, collecting ideas — and the new message is just more content with no instruction of its own, it is THE NEXT PIECE OF THAT JOB. Add it to the same note, in the same way, and say in one short line where it went. Do not ask what to do with it.",
    "• If an earlier request failed, was stopped, or never got an answer, and the user now says \"ну?\", \"сделай\", \"напиши это\", \"давай\", \"повтори\", \"so do it\" — they mean THAT request. Carry it out now.",
    "• Never answer \"I did not understand what you want\" when the conversation shows it. If two readings are genuinely equally likely, take the more useful one, do it, and name the other in one line.",
    "• A message that starts a clearly new topic ends the previous job; you do not have to keep appending to the old note.");

  if (channel === "telegram") {
    /* Telegram renders proper markdown now — headings, lists, tables and all.
       Worth saying outright: told only "write markdown", a model aims at the
       old bold-and-italic dialect and produces a wall of paragraphs, which is
       what a long answer on a phone screen must not be. */
    lines.push("• This answer is read in a Telegram chat on a phone. It renders full markdown, so use it: `##` headings to break a long answer into parts, `-` and `1.` lists, `- [ ]` checkboxes for things to do, `---` between big sections, tables where the content really is a table, `**bold**` for the thing that matters, `> ` for quoting the user's own notes.");
    lines.push("• Write for a phone screen: lead with the answer, keep paragraphs to two or three sentences, and never send one unbroken block of text. Do not add a heading to a two-line answer — structure a long one, leave a short one short.");
    lines.push("• Do not list your sources at the end; that is added for you.");
  } else if (written) {
    // The answer is written into a note, not spoken — so markdown helps here
    // where it would only be read out as noise in the reactor.
    lines.push("• This answer is saved to a note, not spoken. Write clean, readable markdown: short paragraphs, and headings or lists where they genuinely help. Do not mention that you are writing to a note.");
  } else if (screen) {
    /* The panel's text chat renders markdown, and nothing is read aloud
       there. Prose-only was right for the reactor and wrong here: a video
       summary came back as one wall, its time codes plain text. */
    lines.push("• This answer is read on screen, in a chat that renders markdown; nothing is spoken. Lead with the answer. Short paragraphs; a `-` list or **bold** where it genuinely helps; markdown links where there is something to open. Never one unbroken block of text.");
    lines.push("• Keep it short unless asked for detail.");
  } else {
    lines.push("• Answers are spoken aloud, so write them to be heard: plain sentences, no markdown, no bullet lists, no headings, no code blocks.");
    lines.push("• Keep it to a few sentences unless asked for detail.");
  }

  /* Куда писать, когда место названо местоимением.
   *
   * Живой случай: две записи подряд ушли в «Сентябрь - 2026», а на «напиши
   * туда телефон 650₽» третья легла в «Мысли» сегодняшнего дня. «Туда»
   * указывало на заметку из того же разговора, но правило про разделы дня
   * из описания хранилища оказалось сильнее. У экрана этого не бывает: там
   * открытая заметка подсказывает сама. С телефона подсказки нет, и весь
   * контекст — переписка, поэтому сказать об этом надо прямо.
   */
  if (remoteChannel) {
    lines.push("• \"Туда\", \"там же\", \"добавь ещё\", \"допиши\" without a name mean the note you have already been working with IN THIS CONVERSATION — not the daily note and not the inbox. Look back at what you last opened, created or edited, and write there.");
    lines.push("• A note named in the conversation beats any default rule about where things go. Rules like \"quick thoughts go in the daily note\" are for when no place was named at all.");
    /* "Я уже добавил вашу мысль" — said about "add: ask Mia to proofread",
       written a second earlier. The person cannot see the note; the reply is
       the only receipt they get, so it has to say what went in. */
    lines.push("• After writing, the reply is the person's only receipt: one line saying WHAT went in — their words, briefly quoted — and WHERE. Not \"your thought\", not \"already\": this turn's change happened just now.");
  }

  if (webSearchOK(s)) {
    lines.push("• You can search the public internet when the answer isn't in their notes — use it for current events, facts and anything outside the vault, and say plainly when something came from the web rather than their notes.");
  }

  // Индекс скиллов — короткие описания, полный текст модель тянет сама.
  if (s._skillIndex && s._skillIndex.length) {
    lines.push("", "Guides to Obsidian and to how this vault is built. Load the relevant one with load_skill BEFORE writing or changing anything in that area — these describe file formats you cannot reliably guess, and a file in the wrong shape opens as plain text instead of what the user asked for:");
    for (const sk of s._skillIndex) {
      lines.push(`• ${sk.name} — ${sk.description || ""}`.trim());
    }
    lines.push("Only the guides listed above exist here. A format that has no guide listed means the plugin for it is not installed — say so instead of writing a block that will not render.");
  }

  if (s.canEdit || s.canCreate) {
    /* Seen live, and it was the push to act that caused it: "предложи ещё
       фильмы" came back as three new notes and a line listing their names —
       the person asked to hear something and was handed files instead. The
       rules below are about doing what was asked; this one is about what was
       asked. */
    lines.push("• A question, \"tell me\", \"explain\", \"suggest\", \"recommend\", \"what do you think\", \"summarise\" — is answered IN THE REPLY, in words. Do not create or change notes for it. Write to the vault only when this message asks for it (create, add, save, write down, mark, put in the base). An \"add\" earlier in the conversation is not standing permission: read each message on its own.");
    lines.push("• When a message asks for both — \"suggest films and add them\" — do both, and the reply still carries the answer itself: each item with a line about it, not only the names of the notes you made. Notes are a copy of the answer, never a replacement for it.");
    lines.push("• When you change a note, do it — do not ask permission first, and do not describe what you would do. The user can always say \"undo that\".");
    // The single most common failure, and the one that reads as the assistant
    // being useless: it replies "I'll create that note" and the turn ends. A
    // promise is not an action, and there is no later in which to keep it.
    lines.push("• NEVER announce work instead of doing it. \"I'll create it\", \"let me write that\", \"I'm making the note\" are forbidden unless the tool call is already in this same turn. Call the tool first, then say what you did, in the past tense. If you cannot, say why — do not promise.");
    lines.push("• Asked for several notes, create all of them, one create_note call each. Do not stop after the first and do not offer to continue.");
    // The failure this replaces: a dozen replace_in_note calls, one of them
    // off by a character, the note left half-rearranged, and an apology.
    lines.push("• Restructuring a note — moving things between sections, reordering, folding things away — is one rewrite_note call, not a chain of small replacements. Read the note, work out how the whole file should read, send it back. Never leave a note half-rearranged.");
    lines.push("• You are never allowed to end a job by telling the user which steps to perform themselves. If a tool refused, say what it said. If you can do it, do it.");
    // A link to a note that does not exist looks identical to a working one
    // until someone clicks it, so it survives review and rots quietly.
    /* Two ways to be confidently wrong about the vault, both seen. */
    lines.push("• The layout above is a summary, not the whole vault. Never tell the user something does not exist because it is not in it — call list_folders, find_files or grep first. They are looking at their own sidebar while you say it.");
    // 215 notes in one turn is not a thing; pretending otherwise ends in a
    // turn that stops halfway with no explanation.
    /* The failure this replaces: asked for 215 notes, the assistant explained
       that 215 was too many, proposed three ways to organise the work, asked
       which the user preferred — and created nothing. A batch delivered beats
       a plan discussed. */
    lines.push("• Asked for far more notes than fit in one turn, START ANYWAY. Write the first batch — around eight, the most useful ones first — and only then say how many were made, how many remain, and that saying \"continue\" gets the next batch. Do not open with the limitation, do not propose three approaches, and never ask which one they want before you have written anything. The answer to \"can you do 215\" is eight notes and a sentence, not a question.");
    lines.push("• A [[link]] must name a note that exists. Use the name a tool gave you back, not the title you asked for — Obsidian changes titles it cannot use as file names. If you link to something you have not created and have not seen in a search result, check it exists first.");
    // The convention lives in the neighbours and nowhere else, so a note made
    // without looking at them comes out orphaned — no link back to its MOC, no
    // tags, filed nowhere.
    lines.push("• A new note has to fit the folder it lands in. Creating one tells you which properties the other notes there carry; add the same ones straight away, including any link back to a parent or index note. Do not leave a note that nothing points at.");
  }
  if (s.canControlUI) {
    lines.push("• You control what is on their screen as well as what is in their notes. Put the thing you are talking about in front of them: open the note you are describing, open a source worth reading, open two notes side by side when you are comparing them. Close what is finished with when they ask.");
    lines.push("• Do this while you answer, not instead of answering — the screen and the words go together.");
    // "Open today's note" was being answered by reading it out. The words are
    // an instruction about the screen, not a question about the contents.
    lines.push("• \"Open\", \"show me\", \"go to\", \"put it up\" are instructions to put a note ON SCREEN — open_note, or daily_note with open: true for a daily one. Reading its contents back is not what was asked. Only summarise it as well if they asked for that too.");
  }
  if (s.canDelete) {
    lines.push("• Deletion always stops for the user's confirmation. Never claim something is deleted before they confirm it.");
  }

  /* The house style for a note, in the prompt rather than behind a tool.
     This is what a careful person does first and a model does last: look at
     how notes are made here before making one. Reading it costs a couple of
     hundred tokens once per turn and saves every note from coming out as a
     stranger in its own folder. */
  if (s.canCreate) {
    try {
      const tpl = plugin.vault.standardTemplate();
      if (tpl) {
        const raw = (await plugin.app.vault.cachedRead(tpl)).slice(0, 1500);
        lines.push("",
          `How a note is built in this vault — the template "${tpl.basename}":`,
          "```", raw, "```",
          "Every note you create follows this: the same properties in the same order, the same headings, the same links and buttons. "
          + "Fill the properties in rather than leaving them blank — the parent MOC, the date, the tags that fit. "
          + "Template placeholders are yours to resolve: `<% tp.date.now(\"YYYY-MM-DD\") %>` becomes today's date, `<% tp.file.title %>` becomes the note's title, `<% tp.file.cursor() %>` is simply removed. Nothing processes them after you. "
          + "A different kind of note — a project, a book, a board — has its own template; read that one with read_template instead.");
      }
    } catch { /* a template that cannot be read is not worth failing a turn over */ }
  }

  // The map of the vault. Cached for the session — it reads metadata only, but
  // it reads all of it, and it goes into every single prompt.
  if (s.vaultMap !== false) {
    if (!plugin.vault._map) {
      try { plugin.vault._map = plugin.vault.describeVault(); } catch { plugin.vault._map = ""; }
    }
    if (plugin.vault._map) lines.push("", "How this vault is laid out:", plugin.vault._map);
  }
  /* Что человек сам рассказал про своё хранилище. Либо полем в настройках,
     либо заметкой «elton-ai» в самом хранилище — тогда описание уезжает
     вместе с шаблоном, и в новом хранилище ассистент знает структуру, пока
     никто ничего не настраивал. Поле сильнее: если его заполнили руками,
     значит именно это и хотели сказать. */
  let vaultNotes = String(s.vaultNotes || "").trim();
  if (!vaultNotes) {
    try { vaultNotes = await plugin.vault.readGuide(); } catch { vaultNotes = ""; }
  }
  if (vaultNotes) {
    lines.push("", "What the user says about how their vault works:", vaultNotes.slice(0, 3500));
  }

  // The note that carries the user's own context. Read fresh each turn so
  // edits to it take effect without a reload.
  if (s.contextNote) {
    try {
      const f = plugin.vault.resolve(s.contextNote);
      if (f) {
        const body = stripMarkdown(await plugin.app.vault.cachedRead(f)).slice(0, 4000);
        if (body) lines.push("", "What the user told you about themselves and their work:", body);
      }
    } catch {}
  }

  /* Language, said properly and said last.
     One line in the middle of a long prompt lost to the notes themselves: a
     conversation started in English drifted into Russian a few turns in,
     because everything the assistant had read was Russian and that weighs
     more than a passing instruction. The rule needs the distinction spelled
     out — what you READ has nothing to do with what you WRITE — and it needs
     to be near the end, where a model weighs it most. */
  lines.push("",
    "LANGUAGE. Answer in the language the user wrote or spoke to you in, and keep it for the whole conversation.",
    "Their notes may be in a different language from the one they are talking to you in. That changes nothing: you read whatever language the notes are in, and you answer in theirs. Quoting a note does not switch you into its language — quote it as it is written and carry on in the language of the conversation.",
    "If they switch languages, switch with them; until then, do not drift.");
  // Spelled out rather than mentioned in passing. One clause at the end of a
  // long prompt was not enough to stop "the last couple of days" being served
  // from February: the model had the date and no reason to connect it to the
  // fact that its only search tool cannot see dates at all.
  lines.push("",
    `Today is ${todayKey()} (DD-MM-YYYY).` + (plugin.vault.dailyFolder()
      ? ` Daily notes in this vault are named like "${formatDay(new Date(), plugin.vault.dailyFormat())}" — that is today's.`
      : ""),
    "Anything about a stretch of time — \"the last few days\", \"this week\", \"lately\", \"recently\" — is answered with recent_notes, never with search_notes. search_notes ranks by topic alone and cannot tell this month from last year.",
    "Before you say when something happened, check the date you were actually given for it. Do not date anything from memory, and do not present an old note as recent.");
  return lines.join("\n");
}

/* ============================================================
 *  Runner
 *
 *  `onEvent` reports progress to the view: tool activity, the final
 *  answer, and errors. Destructive tools call back through
 *  `confirm` and block until the user answers with the keyboard.
 * ========================================================== */
class Agent {
  constructor(plugin) {
    this.plugin = plugin;
    this.cancelled = false;
    // Aborting the request is what makes "stop" mean stopped. Without it the
    // panel went quiet while the model carried on writing, and billing with it.
    this.abort = typeof AbortController !== "undefined" ? new AbortController() : null;
    // Which notes fed this answer. Chat mode lists them under the reply so
    // an answer can be traced back to what it came from.
    this.sources = [];
    // Did this turn actually do anything — create, edit, open, delete? What
    // the promise check is checked against.
    this.acted = false;
    // The promise check fires once per turn, never in a loop.
    this.checked = false;
    // What the model said before being sent back, in case the second attempt
    // comes back emptier than the first.
    this.firstAnswer = "";
  }

  cancel() {
    this.cancelled = true;
    if (this.abort) { try { this.abort.abort(); } catch {} }
  }

  /**
   * One model call, streamed where that is possible and buffered where it is
   * not. A stream that fails for any reason — CORS, a proxy that will not
   * chunk, a provider that ignores `stream` — falls back rather than surfacing:
   * the answer matters more than the way it arrived.
   */
  async ask(messages, opts, onDelta) {
    const ai = this.plugin.ai;
    // Not gated on onDelta: the reactor shows nothing as it arrives, but it
    // still gains the thing streaming brings with it — a request that can
    // actually be aborted. Voice answers are the long ones, so that is where
    // "stop" quietly costing money mattered most.
    const streamable = this.plugin.settings.streamReplies && ai.canStream();
    if (streamable) {
      try {
        return await ai.chatStream(messages, { ...opts, signal: this.abort && this.abort.signal }, onDelta);
      } catch (e) {
        if (this.cancelled || (e && e.name === "AbortError")) throw e;
        console.warn("[Elton AI] streaming unavailable, falling back:", e.message);
      }
    }
    return await ai.chat(messages, opts);
  }

  /**
   * Does this answer promise something the turn never did?
   *
   * Both halves have to be true. A reply that says "I'll open it" right after
   * open_note ran is fine — that is a clumsy tense, not a broken promise, and
   * sending the model back for it would cost a request to fix grammar. What
   * matters is a promise with an empty transcript behind it.
   */
  brokenPromise(text) {
    const said = String(text || "");
    if (!said.trim()) return false;
    if (this.acted) return false;
    if (PROMISE_RE.test(said)) return "promise";
    // Only where writing is possible at all: with editing off, "I added" is
    // not something it could have been tempted to do.
    if ((this.plugin.settings.canEdit || this.plugin.settings.canCreate) && CLAIM_RE.test(said)) return "claim";
    return false;
  }

  /** Sources worth showing under the answer. None when the turn wrote
   *  something: the notes it looked through to decide where to write are not
   *  what the reply rests on, and the change itself is shown beside it. */
  shownSources() {
    return (this.changes && this.changes.length) ? [] : (this.sources || []);
  }

  noteSource(file) {
    if (!file || this.sources.some((s) => s.path === file.path)) return;
    this.sources.push({ path: file.path, title: file.basename });
  }

  async run(history, userText, opts) {
    /* Everything this turn changes in the vault, as the journal saw it — not
       as the model described it. The conversation memory keeps this list,
       so "add this too" can find the note the last turn wrote. */
    this.changes = [];
    // Notes put on screen this turn: the first may take the current tab, the
    // rest open beside it — "open X and Y" left only Y on screen.
    this.openedThisTurn = 0;
    const J = this.plugin.journal;
    const sink = (e) => this.changes.push(e);
    if (J) { J.sinks.add(sink); J.channel = (opts && opts.channel) || "panel"; }
    try { return await this.runInner(history, userText, opts); }
    finally { if (J) J.sinks.delete(sink); }
  }

  /** What this turn did, one line per change, for the memory. */
  didList() {
    const seen = new Set();
    const out = [];
    for (const e of this.changes || []) {
      // Three edits to the same note are one fact for the conversation.
      const k = e.kind + "|" + e.path;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(describeChange(e));
    }
    return out;
  }

  /** The skill index, fetched once a session: tools and the prompt both need it. */
  async ensureSkills() {
    const s = this.plugin.settings;
    // Индекс скиллов подтягиваем один раз за сессию: он нужен и инструментам,
    // и системному промпту. Нет прокси или сети — просто работаем без них.
    // Built-in guides first, then whatever the proxy adds for subscribers.
    // The built-in ones ship inside main.js, so they are there for everyone
    // who installed the plugin, with no key and no second download.
    if (s._skillIndex === undefined) {
      let remote = [];
      try { remote = await this.plugin.ai.skillIndex(); } catch { remote = []; }
      const builtin = builtinSkillsFor(this.plugin.app);
      const taken = new Set(remote.map((x) => x.name));
      s._skillIndex = remote.concat(builtin.filter((x) => !taken.has(x.name)));
    }
  }

  /** The user's words, with the note on screen in front of them when there is one. */
  async openerFor(userText, channel) {
    const plugin = this.plugin;
    const s = plugin.settings;
    const V = plugin.vault;
    /* The note on screen is the strongest clue to what "this" refers to —
       but only for someone who is looking at that screen.
       From a phone there is no screen: the note open in Obsidian is whatever
       was left there hours ago, and calling it "the note the user is looking
       at" makes it win over the conversation. Live case: the reply about
       «сентябрь-2026» was followed by «добавь туда ещё расходы», and the
       expenses went into the daily note — because the daily note was open on
       the computer and had been announced as the thing in front of the user.
       For remote channels the history is the only honest context. */
    const remote = channel === "connector" || channel === "telegram";
    const active = remote ? null : plugin.lastNote;
    let opener = userText;
    if (active && s.canRead && V.inScope(active.path)) {
      try {
        /* How much of the open note comes along.
           It was 1500 characters, which on a daily note is the frontmatter,
           the button row and the habits — everything except what was written
           that day. Asked about a 48 KB note, the assistant said there was no
           material in it, and from where it sat that was true.
           Now it gets a real read, and when even that is not the whole note
           it is TOLD so — otherwise it treats the opening as the article and
           answers confidently about a note it has only glanced at. */
        const LIMIT = 6000;
        const body = await V.read(active, LIMIT);
        const clipped = body.endsWith("…");
        const note = clipped
          ? `\n[This is only the beginning of the note — it is longer than what you can see here. Read the whole thing with read_note("${active.path}") before answering anything about its contents.]`
          : "";
        opener = `[The note currently open on the user's screen is "${active.basename}" (${active.path}). Its content:\n${body}\n${note}]\n\nThe user says: ${userText}`;
      } catch {}
    }
    return opener;
  }

  async runInner(history, userText, { onEvent, confirm, onSegment, onDelta, written = false, channel = "", images = null, screen = false }) { // images: only CliAgent uses them; an API model gets a description instead
    const plugin = this.plugin;
    /* From the phone or Telegram nobody is looking at the computer. A note
       opened there is a tab nobody asked for, and the reply then said "it is
       open on your screen" to someone holding a phone — seen live. */
    this.remote = channel === "connector" || channel === "telegram";
    const s = plugin.settings;
    const V = plugin.vault;
    await this.ensureSkills();
    const tools = buildTools(s, plugin);

    const messages = [
      { role: "system", content: await buildSystemPrompt(plugin, { written, channel, screen }) },
      ...history,
    ];

    const opener = await this.openerFor(userText, channel);
    messages.push({ role: "user", content: opener });

    const budget = { maxTokens: plugin.settings.replyTokens };

    /* Two models, split by what the step is actually for.
       Measured through the proxy on the same request: picking a tool takes
       Sonnet 2.6s and Gemini Flash 0.6s, and they pick the SAME tool — the
       decision is "which of these seventeen", not a judgement call. That step
       repeats two to four times a turn, so it is most of the wait before the
       first word. Writing the answer is the one step where the strong model
       earns its keep, and it happens once. */
    const fast = fastModelFor(s);
    // True once the strong model has taken over. From then on it runs the loop
    // itself — it can still call tools, which is what makes "create a note"
    // actually create one.
    let handed = !fast;

    for (let step = 0; step < MAX_STEPS; step++) {
      if (this.cancelled) return null;
      const opts = handed ? { tools, ...budget } : { tools, ...budget, model: fast };
      // Deltas are only worth showing for the step that turns out to be the
      // answer, and which step that is only becomes clear once it arrives with
      // no tool calls. So they go out as they come and the view discards them
      // if the step turns out to have been a search after all.
      let msg;
      try { msg = await this.ask(messages, opts, handed ? onDelta : null); }
      catch (e) {
        /* The service does not have this quick model. The main one is the
           user's own choice, so it does the whole turn instead of the turn
           ending here. Any other refusal — the key, the balance, the network —
           would meet the main model too, and is reported as it is. */
        const why = String((e && e.message) || e);
        const byName = /^HTTP \d/.test(why) && why.includes(fast.split("/").pop());
        if (handed || this.cancelled || !(byName || /^HTTP 404\b/.test(why))) throw e;
        if (/^HTTP 40[04]\b/.test(why)) NO_FAST.add(fastKey(s, fast));
        handed = true;
        continue;
      }
      if (this.cancelled) return null;

      const calls = msg.tool_calls || [];
      if (!calls.length) {
        if (handed) {
          // Read the answer before handing it over. A promise with nothing
          // behind it goes back to the model once, with its own words quoted.
          const broken = this.checked ? false : this.brokenPromise(msg.content);
          if (broken) {
            this.checked = true;
            // Kept, because the second attempt can come back worse. Seen on a
            // real vault: a good three-paragraph answer was replaced by "I
            // read your notes and answered, no action was needed" — the check
            // fired, the model had nothing to do, and the answer was lost.
            this.firstAnswer = String(msg.content || "");
            if (onDelta) onDelta(null, "");
            messages.push({ role: "assistant", content: this.firstAnswer });
            messages.push(broken === "claim" ? KEEP_CLAIM : KEEP_PROMISE);
            continue;
          }
          /* Nothing came of the second pass — no tool call, and an answer
             that is now about the checking rather than about the question.
             The first one was the real one. */
          if (this.checked && !this.acted && this.firstAnswer
            && String(msg.content || "").length < this.firstAnswer.length) {
            return await this.finishAnswer(messages, { content: this.firstAnswer }, budget, onSegment);
          }
          if (this.acted) msg.content = dropAlready(this.firstAnswer ? mergeAfterCheck(this.firstAnswer, msg.content) : msg.content);
          return await this.finishAnswer(messages, msg, budget, onSegment);
        }
        // The quick model has stopped reaching for tools. Everything it
        // gathered is in `messages`; the strong model continues from here —
        // answering, or doing the work the quick one only talked about.
        handed = true;
        if (onDelta) onDelta(null, "");
        messages.push(TAKE_OVER);
        continue;
      }
      if (onDelta) onDelta(null, "");   // that step was tool use — clear the draft

      messages.push(msg);
      for (const call of calls) {
        /* Arguments that did not survive the trip.
           A tool call is JSON the model writes token by token, so a long note
           can run into the reply ceiling mid-string and arrive as broken JSON.
           This used to be caught and thrown away — `args` stayed `{}` and the
           call ran anyway, which is how a request for eight notes about ESP32
           produced two files called "Untitled" in the vault root. Seen live.
           An empty object is not a valid call: say so and let it retry. */
        const raw = String(call.function.arguments || "").trim();
        let args = null;
        try { args = JSON.parse(raw || "{}"); } catch { args = null; }
        if (!args || typeof args !== "object") {
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: "Your arguments for this call were cut off before they were complete, so nothing was done. "
              + "Call it again with shorter content — write the note in a few paragraphs rather than a long one.",
          });
          continue;
        }

        let result;
        try {
          result = await this.runTool(call.function.name, args, { onEvent, confirm });
          // Recorded from what actually ran, not from what the model said it
          // would run: a call that threw did not happen.
          // Opening the daily note counts as acting; reading it does not.
          if (ACTION_TOOLS.has(call.function.name)
            || (call.function.name === "daily_note" && args.open)) this.acted = true;
        } catch (e) {
          result = "That failed: " + e.message;
        }
        /* 8000 is plenty for one note or a search, and keeps a runaway result
           from eating the context. A range of daily notes is the exception:
           it is many notes on purpose, sized by the tool itself, and cutting
           it here is how "all my thoughts for November" ended on the 6th. */
        const cap = call.function && LONG_RESULT_TOOLS.has(call.function.name) ? 64000 : 8000;
        messages.push({ role: "tool", tool_call_id: call.id, content: String(result).slice(0, cap) });
      }
    }

    // Out of steps — ask for a plain answer with whatever it has. `tools` goes
    // with it for the reason in HANDOVER: dropping it here returned an empty
    // message, so running out of steps produced no answer at all.
    const final = await this.ask(messages.concat([HANDOVER]), { tools, ...budget }, onDelta);
    return await this.finishAnswer(messages, final, budget, onSegment);
  }

  /**
   * Stitch a truncated reply back together. Models hit `max_tokens` and stop
   * mid-word without a word of warning — `finish_reason` is the only signal.
   *
   * The cut lands at an arbitrary token, so the seam cannot be glued by
   * guesswork: "начина" + "лся" needs no space, "Всё это" + "работает" does,
   * and nothing in the text says which. So the dangling fragment is dropped
   * back to the last sentence that finished, and the model rewrites from
   * there — a clean join beats a clever one.
   */
  async finishAnswer(messages, msg, opts, onSegment) {
    let text = String(msg.content || "").trim();
    let reason = msg.finishReason;
    // How much of `text` has already been handed over. Fetching the rest takes
    // tens of seconds, so the settled part goes out before that wait, not after.
    let handed = 0;
    const hand = (piece) => { if (onSegment && piece) onSegment(piece); };

    for (let i = 0; i < MAX_CONTINUATIONS && reason === "length"; i++) {
      if (this.cancelled) break;
      const kept = wholeSentences(text);
      if (kept.length > handed) { hand(kept.slice(handed).trim()); handed = kept.length; }
      const next = await this.plugin.ai.chat(
        messages.concat([
          { role: "assistant", content: kept },
          { role: "user", content: CONTINUE_PROMPT },
        ]),
        opts,
      );
      const more = String(next.content || "").trim();
      if (!more) break;
      text = kept ? kept + " " + more : more;
      // Nothing had finished, so the answer was started over — anything handed
      // out would have been from a draft that no longer exists.
      if (!kept) handed = 0;
      reason = next.finishReason;
    }

    // Still truncated after the last allowed round: end on the last finished
    // sentence rather than mid-word. A short clean answer reads as an answer;
    // one that stops mid-word reads as a bug.
    if (reason === "length") text = wholeSentences(text) || text;
    hand(text.slice(handed).trim());
    return text;
  }

  async runTool(name, args, { onEvent, confirm }) {
    const plugin = this.plugin;
    const s = plugin.settings;
    const V = plugin.vault;

    switch (name) {
      case "search_notes": {
        onEvent({ kind: "action", text: t("Searching: {0}", args.query) });
        const hits = await V.search(args.query, 6);
        if (!hits.length) return "Nothing found for that wording. Try other words, or a broader query.";
        const out = [];
        for (const h of hits) {
          const f = V.resolve(h.path);
          if (!f) continue;
          this.noteSource(f);
          out.push(`— "${f.basename}" (${f.path})\n${await V.snippet(f, args.query, 350)}`);
        }
        return "Found:\n\n" + out.join("\n\n");
      }

      case "read_note": {
        const f = V.resolve(args.path);
        if (!f) return `No note called "${args.path}".`;
        this.noteSource(f);
        onEvent({ kind: "action", text: t("Read: {0}", f.basename) });
        /* Long enough to hold a real note.
           At 6000 characters a working daily note arrives as a third of
           itself, and nothing said so — so a rewrite built on it would have
           replaced the file with its own opening. Raised, and when a note is
           still longer than this the model is told which tool it may no
           longer use. */
        const READ_LIMIT = 20000;
        const body = await V.read(f, READ_LIMIT);
        const clipped = body.endsWith("…");
        const warn = clipped
          ? `\n\n[This note is longer than what you can see here — the text above stops partway through. Do NOT call rewrite_note on it: you would replace the whole note with this fragment. Use replace_in_note for the parts you can see, or grep to find the rest.]`
          : "";
        return `"${f.basename}" (${f.path}):\n\n${body}${warn}`;
      }

      case "read_article": {
        onEvent({ kind: "action", text: t("Reading the article…") });
        return await articleTool(plugin, args.url);
      }

      case "watch_youtube": {
        onEvent({ kind: "action", text: t("Watching the video…") });
        return await youtubeTool(plugin, args.url);
      }

      case "search_web": {
        if (!webSearchOK(s)) return "Web search is switched off in settings.";
        onEvent({ kind: "action", text: t("Searching the web: {0}", args.query) });
        const r = await plugin.ai.webSearch(args.query, { maxResults: s.webSearchResults || 5 });
        if (!r.answer && !r.citations.length) return "The web search came back empty. Try different words.";
        const src = r.citations.length ? "\n\nSources:\n" + r.citations.map((c) => `— ${c.title}: ${c.url}`).join("\n") : "";
        return "Web results:\n\n" + (r.answer || "(no summary returned)") + src;
      }

      case "load_skill": {
        const name = String(args.name || "").trim();
        onEvent({ kind: "action", text: t("Reading the guide: {0}", name) });
        // A built-in guide needs no network, so it also works with a local
        // model, with no key, and offline.
        const own = builtinSkillText(name);
        if (own) return `Skill "${name}":\n\n${own}`;
        try {
          const text = await plugin.ai.skillText(name);
          if (!text) return `No skill called "${name}". Available: ${(s._skillIndex || []).map((x) => x.name).join(", ")}`;
          return `Skill "${name}":\n\n${text}`;
        } catch (e) {
          return `Could not load the skill "${name}": ${e.message}`;
        }
      }

      case "open_note": {
        const f = V.resolve(args.path);
        if (!f) return `No note called "${args.path}".`;
        if (this.remote) return `The person is on their phone and cannot see the computer. Read "${f.path}" with read_note and tell them what is in it instead.`;
        await V.openNote(f, { newTab: (this.openedThisTurn++ || 0) > 0 });
        onEvent({ kind: "action", text: t("Opened: {0}", f.basename) });
        return `Opened "${f.basename}" on screen. Tell the user briefly that it is in front of them.`;
      }

      case "list_notes": {
        // Resolve the spoken name first: the model says "inbox", the vault
        // calls it "0. Files/5. Inbox", and a literal prefix match finds
        // neither.
        const dir = V.folder(args.folder);
        if (!dir && args.folder) {
          const all = allFolders(this.plugin.app).filter((p) => p && V.inScope(p)).slice(0, 40);
          return `No folder matching "${args.folder}". Folders that exist:\n${all.join("\n")}`;
        }
        const where = args.where && typeof args.where === "object" && !Array.isArray(args.where) ? args.where : null;
        const fields = (Array.isArray(args.fields) && args.fields.length ? args.fields : Object.keys(where || {})).map(String).slice(0, 8);
        const fm = (f) => {
          const c = plugin.app.metadataCache.getFileCache(f);
          return (c && c.frontmatter) || {};
        };
        const same = (have, want) => {
          if (Array.isArray(have)) return have.some((x) => same(x, want));
          const norm = (v) => String(v == null ? "" : v).replace(/^\[\[|\]\]$/g, "").replace(/^#/, "").trim().toLowerCase();
          return norm(have) === norm(want);
        };
        const inDir = V.files().filter((f) => !dir || f.path.startsWith(dir + "/"));
        const hits = where ? inDir.filter((f) => { const p = fm(f); return Object.entries(where).every(([k, v]) => same(p[k], v)); }) : inDir;
        const cap = where ? 150 : 80;
        const list = hits.slice(0, cap);
        onEvent({ kind: "action", text: t("Looking in: {0}", dir || "/") });
        if (!list.length) {
          return where ? `No note in "${dir || "/"}" has ${JSON.stringify(where)} (${inDir.length} notes checked). Look at one note with read_note to see how the property is really spelled.`
            : `"${dir}" has no notes in it.`;
        }
        const show = (f) => {
          if (!fields.length) return `— ${f.basename} (${f.path})`;
          const p = fm(f);
          return `— ${f.basename} · ` + fields.map((k) => `${k}: ${p[k] === undefined ? "—" : JSON.stringify(p[k])}`).join(" · ");
        };
        return (where ? `${hits.length} of ${inDir.length} notes in "${dir || "/"}" match ${JSON.stringify(where)}:\n` : `"${dir}" contains${inDir.length > cap ? ` ${inDir.length} notes, the first ${cap}` : ""}:\n`)
          + list.map(show).join("\n")
          + (hits.length > cap ? `\n…and ${hits.length - cap} more. Narrow it with where.` : "");
      }

      case "list_folders": {
        const under = String(args.under || "").trim();
        const root = under ? (V.folder(under) || under) : "";
        let all = allFolders(plugin.app).filter((p) => p && V.inScope(p));
        if (root) all = all.filter((p) => p === root || p.startsWith(root + "/"));
        onEvent({ kind: "action", text: t("Looking at the folders") });
        if (!all.length) return under ? `Nothing inside "${under}".` : "This vault has no folders.";
        return `Folders${root ? ` inside "${root}"` : ""} (${all.length}):\n` + all.join("\n");
      }

      case "find_files": {
        onEvent({ kind: "action", text: t("Searching: {0}", args.pattern) });
        const hits = V.listByGlob(args.pattern, 60);
        if (!hits.length) return `Nothing matches "${args.pattern}". Try a looser pattern, like *word*.`;
        return hits.map((f) => `— ${f.basename} (${f.path})`).join("\n");
      }

      case "grep": {
        onEvent({ kind: "action", text: t("Searching: {0}", args.query) });
        const hits = await V.grep(args.query, args.pattern, 40);
        if (!hits.length) return `"${args.query}" does not appear in any note.`;
        for (const h of hits.slice(0, 8)) { const f = V.resolve(h.path); if (f) this.noteSource(f); }
        return hits.map((h) => `${h.path}:${h.line}  ${h.text}`).join("\n");
      }

      case "recent_notes": {
        const days = Math.min(60, Math.max(1, Number(args.days) || 3));
        onEvent({ kind: "action", text: t("Looking at the last {0} days", days) });
        const files = V.recentNotes(days, 30);
        if (!files.length) return `Nothing was written or changed in the last ${days} days.`;
        // Not sources: a list of names is not something the answer was built
        // from. The notes it then opens with read_note become sources there.
        // The date goes on every line: without it the model has the notes but
        // still no idea which of them is yesterday's.
        const lines = files.map((f) => `${todayKey(new Date(f.stat.mtime))}  ${f.path}`);
        return `Notes changed in the last ${days} days, newest first (today is ${todayKey()}):\n${lines.join("\n")}\n\nRead the ones that matter with read_note.`;
      }

      case "daily_note": {
        // Asked to open it, make it if it isn't there — through Obsidian's own
        // command, so the user's template and Templater do their work. Asked
        // about it, never create anything: a question is not a request for a
        // new file.
        const f = args.open ? await V.ensureDailyNote(args.when) : V.dailyNote(args.when);
        if (!f) {
          return args.open
            ? `There is no daily note for "${args.when}" and Obsidian could not make one — the Daily notes core plugin may be switched off.`
            : `No daily note for "${args.when}".`;
        }
        if (args.open) {
          await V.openNote(f, { newTab: (this.openedThisTurn++ || 0) > 0 });
          onEvent({ kind: "action", text: t("Opened: {0}", f.basename) });
          return `Opened the daily note "${f.basename}" (${f.path}) on screen. Say briefly that it is in front of them.`;
        }
        onEvent({ kind: "action", text: t("Read: {0}", f.basename) });
        return `Daily note "${f.basename}":\n\n${await V.read(f, 4000)}`;
      }

      case "daily_notes": {
        const days = V.dailyNotesBetween(args.from, args.to || "today");
        const sec = String(args.section || "").trim();
        if (!days.length) return "No dates in that range.";
        onEvent({ kind: "action", text: t("Reading daily notes: {0} – {1}", days[0].date, days[days.length - 1].date) });
        const parts = [], none = [], blank = [];
        const CAP = 60000;
        let total = 0, stoppedAt = "";
        for (const d of days) {
          if (!d.file) { none.push(d.date); continue; }
          let body;
          try { body = await this.plugin.app.vault.cachedRead(d.file); } catch { none.push(d.date); continue; }
          if (sec) body = VaultBridge.sectionOf(body, sec);
          body = body.trim();
          if (!body) { blank.push(d.date); continue; }
          if (body.length > 8000) body = body.slice(0, 8000) + "\n…";
          if (total + body.length > CAP) { stoppedAt = d.date; break; }
          total += body.length;
          parts.push(`### ${d.date} — ${d.file.basename}\n${body}`);
          this.noteSource(d.file);
        }
        const range = `${days[0].date} … ${days[days.length - 1].date}`;
        if (!parts.length) {
          return sec
            ? `No daily note in ${range} has anything under a heading like "${sec}".` + (none.length ? ` Days without a daily note: ${none.length}.` : "")
            : `There are no daily notes in ${range}.`;
        }
        const tail = [];
        if (blank.length) tail.push(sec ? `Nothing under "${sec}" on: ${blank.join(", ")}.` : `Empty notes on: ${blank.join(", ")}.`);
        if (none.length) tail.push(`No daily note on ${none.length} of the ${days.length} days.`);
        if (stoppedAt) tail.push(`Stopped at ${stoppedAt}: the rest did not fit in one reply. Call daily_notes again from ${stoppedAt} and read the rest before you answer — unless the user asked only about the start of the range.`);
        return `Daily notes ${range}${sec ? `, only the "${sec}" part` : ""} — ${parts.length} days with content:\n\n${parts.join("\n\n")}\n\n${tail.join("\n")}\n\nThis is everything the vault has for those days. If the user asked for all of it, give all of it, day by day — do not shorten it to a few examples.`;
      }

      case "list_tabs": {
        if (!s.canControlUI) return "Working with tabs is switched off in settings.";
        const tabs = V.listTabs();
        onEvent({ kind: "action", text: t("Looking at what's open") });
        if (!tabs.length) return "The main area is empty — nothing is open.";
        return "Open right now:\n" + tabs.map((x, i) =>
          `${i + 1}. "${x.title}"${x.path ? ` (${x.path})` : ` [${x.type}]`}${x.active ? " — in front" : ""}`).join("\n");
      }

      case "open_url": {
        if (!s.canControlUI) return "Opening web pages is switched off in settings.";
        try {
          const r = await V.openUrl(args.url);
          onEvent({ kind: "action", text: t("Opened: {0}", r.url) });
          return r.where === "obsidian"
            ? `Opened ${r.url} in a tab in front of the user. Say briefly what it is.`
            : `The web viewer is switched off, so ${r.url} opened in the system browser instead. Tell the user that.`;
        } catch (e) {
          return `Could not open that: ${e.message}`;
        }
      }

      case "close_tab": {
        if (!s.canControlUI) return "Working with tabs is switched off in settings.";
        const wantsAll = !!args.all || !String(args.name || "").trim();
        const targets = V.matchTabs(wantsAll ? "" : args.name).filter((x) => x.type !== VIEW_TYPE);
        if (!targets.length) {
          return wantsAll ? "There is nothing open to close."
            : `Nothing open is called "${args.name}". Call list_tabs to see what actually is.`;
        }
        // One tab named outright is what was asked for. Everything at once, or
        // a vague word that caught several, is not — that gets a keypress.
        if (wantsAll || targets.length > 1) {
          const ok = await confirm({
            title: t("Close tabs?"),
            body: targets.map((x) => x.title).join("\n"),
            note: t("Notes save as you type, so nothing is lost."),
            danger: false,
          });
          if (!ok) return "The user declined, so nothing was closed. Say so plainly and do not try again.";
        }
        const closed = V.closeTabs(targets);
        onEvent({ kind: "action", text: t("Closed: {0}", closed.length) });
        if (!closed.length) return "Nothing could be closed — the only match was the assistant's own panel.";
        return `Closed: ${closed.map((n) => `"${n}"`).join(", ")}.`;
      }

      case "open_notes": {
        if (!s.canControlUI) return "Working with tabs is switched off in settings.";
        const list = Array.isArray(args.paths) ? args.paths : [];
        // A cap, because "open everything about X" against a search result is
        // a way to end up with sixty tabs and a wedged window.
        const opened = [];
        const missing = [];
        for (const p of list.slice(0, 12)) {
          const f = V.resolve(p);
          if (!f) { missing.push(p); continue; }
          // Each in a tab of its own: "open these" means side by side, not one
          // after another in the same place.
          await V.openNote(f, { newTab: true });
          this.openedThisTurn = (this.openedThisTurn || 0) + 1;
          this.noteSource(f);
          opened.push(f.basename);
        }
        if (!opened.length) return `None of those could be found: ${missing.join(", ")}`;
        onEvent({ kind: "action", text: t("Opened {0} notes", opened.length) });
        return `Opened ${opened.length}: ${opened.join(", ")}.`
          + (missing.length ? ` Not found: ${missing.join(", ")}.` : "")
          + (list.length > 12 ? ` Only the first 12 were opened, out of ${list.length}.` : "");
      }

      case "open_beside": {
        if (!s.canControlUI) return "Working with tabs is switched off in settings.";
        const f = V.resolve(args.path);
        if (!f) return `No note called "${args.path}".`;
        await V.openNoteSplit(f);
        this.noteSource(f);
        onEvent({ kind: "action", text: t("Opened beside: {0}", f.basename) });
        return `Opened "${f.basename}" beside what was already there.`;
      }

      case "read_template": {
        const want = String(args.name || "").trim();
        const list = V.templates();
        const low = want.toLowerCase().replace(/\.md$/, "");
        const f = list.find((x) => x.path === want)
          || list.find((x) => x.basename.toLowerCase() === low)
          || list.find((x) => x.basename.toLowerCase().includes(low));
        if (!f) return `No template called "${want}". These exist: ${list.map((x) => x.basename).join(", ") || "none"}`;
        onEvent({ kind: "action", text: t("Reading the template: {0}", f.basename) });
        // Raw, not stripped: the frontmatter and the placeholders ARE the
        // template. Reading it as prose would drop exactly the part that
        // decides what the finished note looks like.
        const raw = await plugin.app.vault.cachedRead(f);
        return `Template "${f.basename}" (${f.path}):\n\n${raw.slice(0, 6000)}\n\n`
          + "Build the new note on this: same properties, same headings, same links. "
          + "Replace template placeholders ({{date}}, <% ... %> and the like) with real values — "
          + "the assistant's notes are not processed by the template plugin afterwards.";
      }

      case "create_note": {
        if (!s.canCreate) return "Creating notes is switched off in settings.";
        // Second guard, for the same failure seen from the other side: a call
        // that arrives without a title is not a note anyone asked for. Left
        // to itself, `safeTitle("")` names it "Untitled" and files it in the
        // vault root — rubbish that then has to be found and deleted by hand.
        if (!String(args.title || "").trim()) {
          return "No title came through — the call was probably cut short. Call create_note again with a title and a shorter body.";
        }
        /* And a body. Asked for three notes on a subject, the model created
           three empty files and reported them as "ready to fill in" — which
           is three chores, not three notes. Seen live, twice. An empty note
           is refused with the reason, and it writes one.
           The floor is deliberately low: a genuinely short note is fine, a
           blank one is not. */
        if (String(args.content || "").replace(/\s/g, "").length < 20) {
          return "That note has no content, so it was not created. A note nobody wrote anything in is a chore, not a note. "
            + "Call create_note again with the note actually written — what it is about, what matters, what to do with it. "
            + "If you meant to write it in a later step, write it now instead: there is no later step.";
        }
        if (s.confirmEveryEdit) {
          const ok = await confirm({ title: t("Confirm change"), body: `${t("Created: {0}", safeTitle(args.title))}`, danger: false });
          if (!ok) return "The user declined. Do not retry.";
        }
        const f = await V.createNote(args.title, args.content, args.folder);
        onEvent({ kind: "action", text: t("Created: {0}", f.basename) });
        if (!this.remote) await V.openNote(f, { newTab: (this.openedThisTurn++ || 0) > 0 });
        /* The exact name to link with, spelled out.
           Obsidian may have changed the title on the way in — a colon or a
           slash is not allowed in a file name — and a link written from the
           title you asked for then points at nothing. Which is what happened:
           a board created as "Изучение ESP32" was linked from the MOC as
           "[[MOC - Изучение ESP32]]", and the card sat there grey. */
        const checked = checkReport(await checkWrittenBlocks(plugin.app, args.content, f.path));
        return `Created "${f.basename}" at ${f.path}` + checked + (this.remote
          ? ". The person is on their phone: say in one short line where the note went and what it is called — not that it is open. "
          : " and opened it. ")
          + `Link to it as [[${f.basename}]] — exactly that, it is the real file name. `
          + V.folderConventions(f.parent && f.parent.path);
      }

      case "create_board": {
        if (!s.canCreate) return "Creating notes is switched off in settings.";
        if (!V.kanbanReady()) return "The Kanban plugin is not enabled, so a board cannot be rendered. Offer an ordinary note instead.";
        /* An empty board is the same failure as an empty note, and it kept
           happening: asked for a project to learn ESP32, the model made one
           column called "Idea" with nothing in it. That is not a project, it
           is a chore with a title. Refused, with what to do instead. */
        {
          const cols = Array.isArray(args.columns) ? args.columns : [];
          const cards = cols.reduce((n, c) => n + ((c && Array.isArray(c.cards)) ? c.cards.filter(Boolean).length : 0), 0);
          if (cols.length < 2 || cards < 3) {
            return "That board was not created: it has "
              + `${cols.length} column(s) and ${cards} card(s). A board is a project broken into stages — `
              + "give it the stages this vault uses (or Idea / In progress / Done) and fill them with the real steps of the work, "
              + "eight or ten cards in the order they would be done. Call create_board again with the whole thing.";
          }
        }
        if (s.confirmEveryEdit) {
          const ok = await confirm({ title: t("Confirm change"), body: `${t("Created: {0}", safeTitle(args.title))}`, danger: false });
          if (!ok) return "The user declined. Do not retry.";
        }
        const f = await V.createBoard(args.title, args.columns, args.folder, args.properties);
        onEvent({ kind: "action", text: t("Board created: {0}", f.basename) });
        // Opened AS a board, not as the markdown it is made of.
        if (!this.remote) await V.showAsBoard(f);
        const names = (args.columns || []).map((c) => c && c.name).filter(Boolean).join(", ");
        return `Created the board "${f.basename}" at ${f.path} with columns: ${names}. ` + (this.remote ? "The person is on their phone; it was not opened. " : "It is open and rendering as a board. ")
          + `Link to it as [[${f.basename}]] — exactly that, it is the real file name. `
          + V.folderConventions(f.parent && f.parent.path);
      }

      case "append_note": {
        if (!s.canEdit) return "Editing notes is switched off in settings.";
        const f = V.resolve(args.path);
        if (!f) return `No note called "${args.path}".`;
        if (s.confirmEveryEdit) {
          const ok = await confirm({ title: t("Confirm change"), body: `${f.basename}\n\n${String(args.content).slice(0, 400)}`, danger: false });
          if (!ok) return "The user declined. Do not retry.";
        }
        await V.appendToNote(f, args.content, args.heading);
        onEvent({ kind: "action", text: t("Edited: {0}", f.basename) });
        return `Added it to "${f.basename}".` + checkReport(await checkWrittenBlocks(plugin.app, args.content, f.path));
      }

      case "replace_in_note": {
        if (!s.canEdit) return "Editing notes is switched off in settings.";
        const f = V.resolve(args.path);
        if (!f) return `No note called "${args.path}".`;
        if (s.confirmEveryEdit) {
          const ok = await confirm({ title: t("Confirm change"), body: `${f.basename}\n\n− ${String(args.find).slice(0, 200)}\n+ ${String(args.replace).slice(0, 200)}`, danger: false });
          if (!ok) return "The user declined. Do not retry.";
        }
        try { await V.replaceInNote(f, args.find, args.replace); }
        catch {
          return `That exact text is not in "${f.basename}". Call read_note("${f.path}") and copy the lines you want to change out of what it returns — that is the file itself, with the links and formatting in it. Do not retype them from memory or from a search snippet.`;
        }
        onEvent({ kind: "action", text: t("Edited: {0}", f.basename) });
        // The new text alone may be half a block; check the blocks it touched, from the file.
        let after = "";
        if (/```|dv\.|views:|filters:/.test(String(args.replace || ""))) {
          try { after = await plugin.app.vault.cachedRead(f); } catch { /* nothing to check */ }
        }
        return `Changed it in "${f.basename}".` + checkReport(await checkWrittenBlocks(plugin.app, after, f.path));
      }

      case "run_command": {
        if (!s.canControlUI) return "Running commands is switched off in settings.";
        const hits = V.findCommands(args.name);
        if (!hits.length) return `Nothing in the command palette matches "${args.name}". Try the words the user actually used, or fewer of them.`;
        // Several matches is a question, not a guess: "delete" matches both
        // "Delete current file" and "Delete paragraph".
        if (hits.length > 1 && hits[0].name.length > String(args.name).length + 12) {
          return `Several commands match "${args.name}":\n`
            + hits.map((c) => `— ${c.name}`).join("\n")
            + `\nCall run_command again with the full name of the one you mean.`;
        }
        const cmd = hits[0];
        const ok = V.runCommand(cmd.id);
        onEvent({ kind: "action", text: t("Ran: {0}", cmd.name) });
        return ok
          ? `Ran the command "${cmd.name}". Tell the user briefly what you did.`
          : `Obsidian refused to run "${cmd.name}" — it is probably unavailable right now (many commands only work with a note open and focused).`;
      }

      case "create_folder": {
        if (!s.canCreate) return "Creating things is switched off in settings.";
        const path = normalizePath(String(args.path || "").trim().replace(/^\/+|\/+$/g, ""));
        if (!path) return "No folder name came through.";
        if (!V.inScope(path)) return "That is outside the folders you are allowed to touch.";
        if (plugin.app.vault.getAbstractFileByPath(path)) return `The folder "${path}" already exists.`;
        await V.ensureFolder(path);
        onEvent({ kind: "action", text: t("Created the folder: {0}", path) });
        return `Created the folder "${path}".`;
      }

      case "move_note": {
        if (!s.canEdit) return "Editing notes is switched off in settings.";
        const f = V.resolve(args.path);
        if (!f) return `No note called "${args.path}".`;
        const from = f.path;
        try {
          const moved = await V.moveNote(f, args.target);
          onEvent({ kind: "action", text: t("Moved: {0}", moved.basename) });
          return `Moved "${from}" to "${moved.path}". Links to it elsewhere were updated.`;
        } catch (e) {
          if (e.message === "exists") return `There is already a note at "${args.target}". Pick another name, or say so instead of overwriting it.`;
          if (e.message === "out-of-scope") return "That destination is outside the folders you are allowed to touch.";
          return `Could not move it: ${e.message}`;
        }
      }

      case "rewrite_note": {
        if (!s.canEdit) return "Editing notes is switched off in settings.";
        const f = V.resolve(args.path);
        if (!f) return `No note called "${args.path}".`;
        const body = String(args.content || "");
        // A rewrite that arrives empty is a truncated call, not a request to
        // empty the note — and the difference matters, because this one
        // replaces everything.
        if (!body.trim()) {
          return "The new contents came through empty, so nothing was changed. Send the whole note back, or use replace_in_note if you only meant to change part of it.";
        }
        const before = await plugin.app.vault.read(f);
        // Losing most of a note to a call that stopped early is the one
        // failure here worth guarding against; the user is asked first.
        if (before.length > 400 && body.length < before.length * 0.4) {
          const ok = await confirm({
            title: t("Rewrite this note?"),
            body: `${f.basename}\n\n${t("It would go from {0} to {1} characters.", before.length, body.length)}`,
            note: t("Undo puts it back exactly as it was."),
            danger: true,
          });
          if (!ok) {
            return "The rewrite was refused because it would have cut the note down to a fraction of its size — "
              + "which usually means you were working from a partial read rather than the whole file. "
              + "Nothing was changed. Use replace_in_note on the specific parts instead.";
          }
        } else if (s.confirmEveryEdit) {
          const ok = await confirm({ title: t("Confirm change"), body: f.basename, danger: false });
          if (!ok) return "The user declined. Do not retry.";
        }
        await V.rewriteNote(f, body);
        onEvent({ kind: "action", text: t("Rewrote: {0}", f.basename) });
        return `Rewrote "${f.basename}". The old version is one "undo that" away.`;
      }

      case "delete_note": {
        if (!s.canDelete) return "Deleting notes is switched off in settings. Tell the user they can enable it there.";
        const f = V.resolve(args.path);
        if (!f) return `No note called "${args.path}".`;
        // The hard stop. Nothing is deleted without a key press, whatever the
        // model decided or the prompt said.
        const ok = await confirm({
          title: t("Confirm deletion"),
          body: f.path,
          note: t("It goes to the system trash, so it can still be recovered from there."),
          danger: true,
        });
        if (!ok) return `The user did not confirm, so "${f.basename}" was NOT deleted. Say so plainly and do not try again.`;
        // A copy first: the system trash cannot be reached from the phone.
        if (plugin.journal) {
          try { await plugin.journal.record("delete", { path: f.path, before: await plugin.app.vault.read(f) }); } catch { /* still delete */ }
        }
        await plugin.app.fileManager.trashFile(f);
        onEvent({ kind: "action", text: t("Deleted: {0}", f.basename) });
        return `Deleted "${f.basename}" (moved to trash).`;
      }

      case "undo_last": {
        if (plugin.journal) {
          const r = await plugin.journal.undo();
          onEvent({ kind: "action", text: r.ok ? t("Undone") : t("Nothing to undo") });
          return r.ok ? `Undid the last change: ${r.text}. "${r.path}" is back to how it was.` : `Nothing was undone: ${r.text}`;
        }
        const p = await V.undo();
        onEvent({ kind: "action", text: p ? t("Undone") : t("Nothing to undo") });
        return p ? `Restored "${p}" to how it was.` : "There is nothing to undo.";
      }

      default:
        return `No such tool: ${name}`;
    }
  }
}
