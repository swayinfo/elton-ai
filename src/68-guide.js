/* ============================================================
 *  The guide (5.0)
 *
 *  The welcome sets things up in eight screens and is gone. This
 *  is the long version, for later: everything the assistant can
 *  do, in chapters, one idea to a page — the same flipping card
 *  as the welcome, because a wall of text in a settings tab is
 *  exactly what nobody reads.
 *
 *  A page can carry phrases to try — a tap puts one into the
 *  panel's input, unsent, so a «write this down» example never
 *  writes anything by itself — and one button that takes you to
 *  the place it talks about.
 * ========================================================== */

/** The chapters, built on each call so they speak the current language. */
function guideChapters() {
  return [
    {
      id: "start", icon: "rocket", title: t("Getting started"),
      sub: t("Connect the AI and open the panel"),
      pages: [
        { title: t("What it is"), text: [
          t("Elton AI is an assistant that lives in your vault. It searches your notes and answers from them, takes down thoughts, and writes new notes from your own templates."),
          t("It is the same assistant everywhere: here in Obsidian, in the app on your phone and in your own Telegram bot — and it remembers the conversation."),
        ] },
        { title: t("Connect the brains"), text: [
          t("First, where answers come from. The simplest is Elton AI: one balance for every model, topped up in a Telegram bot, with a free trial."),
          t("You can also paste your own OpenRouter or OpenAI key, or run a local model (Ollama / LM Studio) — then nothing leaves your computer."),
        ], action: { label: t("Open the AI tab"), tab: "ai" } },
        { title: t("Check it works"), text: [
          t("On the AI tab press «Test connection»: one tiny request. «Connection works» — and you are ready."),
          t("If it says 401 or 403, the key is missing or mistyped. Paste it again, without spaces."),
        ], action: { label: t("Open the AI tab"), tab: "ai" } },
        { title: t("Open the panel"), text: [
          t("The [[✦]] icon on the left ribbon, or the command «Elton AI: Open the chat and type» (Ctrl/Cmd+P). Give it a hotkey — the cursor is already in the box."),
          t("It has two faces: voice — one big dial to press and talk, and text — an ordinary chat. The button in the panel's header switches between them; which one opens first is set on the Home tab."),
        ], action: { label: t("Open the panel"), panel: true } },
      ],
    },
    {
      id: "ask", icon: "message-circle", title: t("How to ask"),
      sub: t("Talk to it as to a person"),
      pages: [
        { title: t("Just ask"), text: [
          t("No commands to learn. It decides by itself which notes to look for, which to open and what to read."),
        ], try: [t("what did I write about sleep?"), t("what is on my plate today?"), t("find my notes about the project and sum them up")] },
        { title: t("«This» means the note on screen"), text: [
          t("«Explain this», «what is this connected to», «add a summary here» — it works with the note you have open."),
          t("Highlight a paragraph, right-click → «Ask the assistant»: the question starts from that text."),
        ], try: [t("explain this"), t("what is this connected to?")] },
        { title: t("It remembers the conversation"), text: [
          t("After «take down a thought» the next message, with no instructions, goes into the same note. Clarify, correct, add — as in a chat with a person."),
          t("A fresh start is the «+» button in the panel's header, or /new in the box."),
        ] },
        { title: t("Shortcuts in the box"), text: [
          t("/ — the list of commands: /new starts a fresh conversation, /history opens past ones, and your scenarios are there too."),
          t("[[ — point at any note. ↑ in an empty box brings back what you sent. Esc returns to the note. Enter sends, Shift+Enter starts a new line."),
        ] },
        { title: t("Every conversation is kept"), text: [
          t("Each conversation is saved as a note. The clock button in the panel's header — or a click on the conversation's title — opens the list: by day, with a search. Pick any one and carry on where you stopped."),
          t("Where they are kept is on the AI tab, in «Conversations»."),
        ], action: { label: t("Open the AI tab"), tab: "ai" } },
        { title: t("Show it a screenshot"), text: [
          t("Press Ctrl+V in the panel's input, drop a picture on the panel or use the paperclip — and ask about it: what this error means, what the table says, how to fill in the form."),
          t("With Claude Code or Codex it looks at the picture itself, no key needed; with a model from the AI tab a vision model looks first. With saved conversations the picture is kept next to the conversation."),
        ], try: [t("what does this error mean?")] },
        { title: t("Send a link: a video or an article"), text: [
          t("Paste a link to a YouTube video or an article — and get the gist: the main ideas, what is worth looking into, and for a video the key moments with time codes you can click. Or ask about it: «what did he say about sleep?»"),
          t("Articles work right away. Videos are read through their subtitles with Apify — that needs your own free key: sign up at apify.com, copy the token from Settings → API & Integrations and paste it in Connections → Apify."),
        ], action: { label: t("Open Connections"), tab: "apify" } },
        { title: t("And about the world"), text: [
          t("With Elton AI or OpenRouter it can search the web — news, facts, prices — and answer by joining what it found to your own notes."),
          t("The switch is on the Access tab, in «Search and the web»."),
        ], action: { label: t("Open the Access tab"), tab: "access" } },
      ],
    },
    {
      id: "write", icon: "pen-line", title: t("Writing notes"),
      sub: t("Thoughts, notes, lists, daily notes"),
      pages: [
        { title: t("Say what to write down"), text: [
          t("A new note lands where yours of the same kind live and looks like yours — from your own template, with your properties."),
        ], try: [t("take down a thought: "), t("make a note about today's meeting"), t("add milk to the shopping list")] },
        { title: t("Daily notes"), text: [
          t("It finds your daily notes by itself and reads them by the range: a week, a month, three months at once — even just one heading of each, like «Thoughts»."),
        ], try: [t("write in today's note: "), t("what did I write last week?"), t("all my thoughts for November")] },
        { title: t("Boards, tables, diagrams"), text: [
          t("It knows the formats of the plugins people use: Kanban boards, Dataview queries, Bases, Excalidraw, Mermaid diagrams, charts and Meta Bind fields — and writes them so that they work."),
        ], try: [t("make a kanban board for the move")] },
        { title: t("Where things live"), text: [
          t("To file things properly it needs three places: the folder for new notes, the daily notes folder and the templates folder. It finds them by itself — check what it found."),
        ], action: { label: t("Open the Access tab"), tab: "access" } },
      ],
    },
    {
      id: "voice", icon: "mic", title: t("Voice"),
      sub: t("Talk instead of typing"),
      pages: [
        { title: t("Press and talk"), text: [
          t("In the voice face of the panel press the dial and speak. It answers out loud; the speaker button in the panel turns its voice off and on."),
        ] },
        { title: t("A key to hold"), text: [
          t("Set a key combination on the Voice tab. Hold it anywhere in Obsidian, speak, let go — the panel opens by itself."),
        ], action: { label: t("Open the Voice tab"), tab: "voice" } },
        { title: t("Hands-free or push-to-talk"), text: [
          t("Hands-free: it hears by itself when you have finished. Push-to-talk: it listens while you hold. One button in the panel switches them — which one suits depends on the room you are in."),
          t("The ear button lets you interrupt it mid-sentence, as you would a person."),
        ] },
      ],
    },
    {
      id: "search", icon: "brain", title: t("Answers from your notes"),
      sub: t("Search by words and by meaning"),
      pages: [
        { title: t("By words — always on"), text: [
          t("Word search works straight away, costs nothing and needs no key. But it finds only notes that contain the words you used."),
        ] },
        { title: t("By meaning — the index"), text: [
          t("Search by meaning finds a note however you put it: ask about «burnout» and «I have nothing left in the tank» comes up."),
          t("For that each note is read once and given a fingerprint of its meaning — that is indexing. A fraction of a cent per note, once; after that only the notes you change, by themselves."),
        ] },
        { title: t("Everything about the index in one place"), text: [
          t("The Index tab in settings, the brain button in the panel's header or the command «Index: search by meaning»: how many notes are in it, how many are waiting, the button to update — and a box to try a search right there."),
          t("The index may be made by a service other than the one that answers: «What the index is made with». Handy when yours has no embedding models."),
        ], action: { label: t("Open the index"), index: true } },
      ],
    },
    {
      id: "trust", icon: "shield-check", title: t("Access and undo"),
      sub: t("What it may touch, and the way back"),
      pages: [
        { title: t("Three levels"), text: [
          t("Read only — searches and answers, changes nothing. Read and write — also creates and edits notes. Full access — also deletes, but every deletion stops and waits for you; from the phone and Telegram it never deletes at all."),
        ], action: { label: t("Open the Access tab"), tab: "access" } },
        { title: t("Private folders"), text: [
          t("Never read, never searched, never indexed, never sent — even when the note is open on your screen. Health, money, other people's details, anything under an agreement."),
        ], action: { label: t("Open the Access tab"), tab: "access" } },
        { title: t("Every change can be undone"), text: [
          t("Each note it creates or edits is saved first. Say «undo that», or press Undo under the answer, on the phone, or in the Edit history on the Access tab."),
        ], try: [t("undo that")] },
      ],
    },
    {
      id: "phone", icon: "smartphone", title: t("The phone app"),
      sub: t("Your vault in your pocket"),
      pages: [
        { title: t("What it is"), text: [
          t("A feed of your own notes, your folders exactly as here, and the same assistant in a chat. It installs straight from the browser — no app store."),
        ] },
        { title: t("How to connect"), text: [
          t("The Phone tab → turn it on → open the link on the phone and type the code → press «Allow» here, on the computer. The code alone opens nothing."),
        ], action: { label: t("Open Connections"), tab: "connector" } },
        { title: t("How it works"), text: [
          t("Your notes stay on this computer: the phone asks, the computer answers, and everything in between is end-to-end encrypted. So Obsidian has to be open on the computer."),
          t("The app works through the Elton AI service, so it needs an Elton AI key — even if answers come from another provider."),
        ] },
        { title: t("Photos and quick capture"), text: [
          t("A photo goes into a note, becomes text from paper, or answers «what is this?» — you choose on the phone before sending."),
          t("Quick capture is a separate key for a button or a widget: it can only create a note, nothing else."),
        ], action: { label: t("Open Connections"), tab: "connector" } },
      ],
    },
    {
      id: "telegram", icon: "send", title: t("Telegram bot"),
      sub: t("Write and send voice from anywhere"),
      pages: [
        { title: t("Your own bot"), text: [
          t("A bot of your own that answers from your vault: write to it or send voice messages from anywhere, the way you would speak to the panel."),
        ] },
        { title: t("Set up in a minute"), text: [
          t("Create a bot with @BotFather and paste its token — the Telegram tab walks you through it. The first person to send /start becomes its owner; it answers nobody else."),
          t("The bot is answered by the computer that holds your vault: while Obsidian is closed it is silent, and what you sent meanwhile is answered when you open the vault."),
        ], action: { label: t("Open Connections"), tab: "telegram" } },
      ],
    },
    {
      id: "scenarios", icon: "wand-2", title: t("Scenarios and automations"),
      sub: t("Saved briefs: by a phrase or on a schedule"),
      pages: [
        { title: t("A scenario is a phrase"), text: [
          t("A saved brief that runs when you say its phrase. Several come ready — sum up the day, sort the inbox, quiz me, what have I forgotten."),
        ], try: [t("wrap up the day"), t("sort the inbox"), t("test me")] },
        { title: t("An automation is a time"), text: [
          t("The same kind of brief, on a schedule: a plan every morning, a review of the week on Sundays. The result lands in a note, on the phone or in Telegram."),
        ], action: { label: t("Open the Scenarios tab"), tab: "scenarios" } },
        { title: t("Your own"), text: [
          t("On the Scenarios tab: a name, phrases separated by commas and what to do, in plain words. All of them are in the «…» button under the input and in the command «Run a scenario»."),
        ], action: { label: t("Open the Scenarios tab"), tab: "scenarios" } },
      ],
    },
    {
      id: "money", icon: "wallet", title: t("Money and models"),
      sub: t("What it costs and how to choose"),
      pages: [
        { title: t("What it costs"), text: [
          t("With Elton AI you pay for what was used; the balance is on the Home tab. Turn on «Show what it cost» on the AI tab — a quiet line under each answer says what it took."),
        ], action: { label: t("Open the AI tab"), tab: "ai" } },
        { title: t("Which model"), text: [
          t("The model is chosen on the AI tab. Fast and cheap ones are fine for everyday notes; strong ones are for long texts and careful thinking."),
        ], action: { label: t("Open the AI tab"), tab: "ai" } },
      ],
    },
    {
      id: "subscription", icon: "plug-zap", title: t("Your Claude or ChatGPT subscription"),
      sub: t("Claude Code or Codex instead of a balance"),
      pages: [
        { title: t("What this is"), text: [
          t("Already paying for Claude (Pro or Max) or ChatGPT (Plus or Pro)? Then the answers can come from Claude Code or Codex on your computer — under your own subscription, with no balance to top up."),
          t("The plugin takes nothing for this and never sees your password or sign-in: it starts the program you installed, the way you would start it yourself."),
        ] },
        { title: t("Switch it on in three steps"), text: [
          t("1. Install Claude Code or Codex and sign in once: in a terminal type «claude» (or «codex login») and follow what it says."),
          t("2. Settings → Connections → MCP → pick the program. Its card says «Ready» when it is installed and signed in."),
          t("3. Press «Ask» under it: a short answer comes back in a few seconds — and that is all. Ask in the panel as before."),
        ], action: { label: t("Open Connections"), tab: "mcp" } },
        { title: t("What stays the same"), text: [
          t("The same assistant: your notes, your templates, your access levels and private folders, every change in the edit history with Undo. The program gets only the plugin's tools — its own files and terminal are switched off."),
          t("The voice is the free system one by default; switch to the lively Elton AI voice under MCP if you like. Pictures it looks at itself; the microphone and search by meaning still need a key on the AI tab."),
          t("It works on the computer. The phone app and Telegram go through it while the computer is on and Obsidian is open."),
        ] },
        { title: t("Your agents and your vault"), text: [
          t("Working in Claude Code or Codex anyway? Let them use your vault: in Connections → MCP turn on «Open the vault to agents on this computer» and press «Add to Claude Code» or «Add to Codex»."),
          t("In a new session there they can search, read and write your notes — with the same rules. Before deleting anything, Obsidian asks you."),
        ], action: { label: t("Open Connections"), tab: "mcp" } },
        { title: t("If something is off"), text: [
          t("«Not installed» — follow «how to install» on the card. «Not signed in» — run «claude» or «codex login» in a terminal once."),
          t("«The subscription limit is used up» — wait for it to reset, or switch back to «The model from the AI tab» for a while. Codex answers more slowly than Claude Code; a lighter model under MCP speeds it up."),
        ], action: { label: t("Open Connections"), tab: "mcp" } },
      ],
    },
    {
      id: "settings", icon: "sliders-horizontal", title: t("Settings, tab by tab"),
      sub: t("What every setting is for"),
      pages: [
        { title: t("How settings are laid out"), text: [
          t("Each tab is one job you come with: connect the AI, choose what it may touch, set up the phone. Home shows the state of everything, each line with the button that fixes it."),
          t("Settings almost nobody changes are folded under «Advanced» at the bottom of a tab, and the bigger groups open in a window of their own."),
        ] },
        { title: t("Home"), text: [
          t("The state of everything: AI, access, the phone, search by meaning, Telegram, scenarios. An update card appears on top when a new version is out."),
          t("Below — the panel: how it opens (voice or text), where (right, left or as a tab), whether it opens with Obsidian; the language; whether to tell you about updates. At the bottom — the feedback bot."),
        ], action: { label: t("Open the Home tab"), tab: "home" } },
        { title: t("AI: connection and model"), text: [
          t("The provider, the key and «Test connection». Then the model that writes the answers, and a quick model for searching: it picks the notes about three times faster, while the answer is still written by the main one."),
          t("With a local model, «Cloud fallback for voice» keeps speech working through a cloud key while the text stays on your computer."),
        ], action: { label: t("Open the AI tab"), tab: "ai" } },
        { title: t("AI: the assistant itself"), text: [
          t("Its name and yours; the character — calm and precise, warm and chatty, short and blunt, or your own; how long its answers may be."),
          t("A context note — a few lines about you that go with every request. Never passwords, money or health. Under «Advanced»: show what each answer cost."),
          t("«Conversations»: whether to save them as notes and in which folder — the history button in the panel lists them."),
        ], action: { label: t("Open the AI tab"), tab: "ai" } },
        { title: t("Voice"), text: [
          t("Voice replies on or off; the language you speak; the speech engine — cloud (best quality, costs tokens) or the system voice (free, offline) — and the speed."),
          t("A key to hold and talk; show the answer as text at once; let me interrupt; a quiet sound while it thinks."),
        ], action: { label: t("Open the Voice tab"), tab: "voice" } },
        { title: t("Access"), text: [
          t("On top — the three levels and the private folders. Then the edit history, each change with Undo."),
          t("«Your vault»: where things live (folders for new notes, daily notes and templates, the template for ordinary notes), what it knows about your vault (a map of folders and your own description of your system), search and the web."),
        ], action: { label: t("Open the Access tab"), tab: "access" } },
        { title: t("Index"), text: [
          t("The switch for search by meaning; how many notes are in the index and how many are waiting; the button; which service and model make it; a box to try a search; keeping it up to date by itself, the weekly reminder, folders left out."),
          t("Under «Advanced» — rebuilding the index from scratch."),
        ], action: { label: t("Open the Index tab"), tab: "index" } },
        { title: t("Scenarios"), text: [
          t("Two lists: by a phrase and on a schedule. A card for each — tap to edit, the switch to turn it off. «Add» makes a new one: a name, its phrases and what to do."),
          t("For the schedule — the days and the time, and where the result goes: a note, the phone, Telegram."),
        ], action: { label: t("Open the Scenarios tab"), tab: "scenarios" } },
        { title: t("Connections"), text: [
          t("Four parts, switched on top of the tab."),
          t("Phone — the switch, the code and the app link, connected devices, and where a quick note lands. Telegram — your own bot: its token and the linked account. MCP — who writes the answers (the AI tab's model, or Claude Code or Codex under your subscription) and opening your vault to agents on this computer. Apify — the key for video and article links."),
        ], action: { label: t("Open Connections"), tab: "connections" } },
      ],
    },
    {
      id: "help", icon: "life-buoy", title: t("If something is wrong"),
      sub: t("The usual problems and what to do"),
      pages: [
        { title: t("It does not answer"), text: [
          t("«No key», 401 or 403 — the key is missing or wrong: the AI tab → «Test connection». A model «no longer available» — pick another one on the same tab."),
        ], action: { label: t("Open the AI tab"), tab: "ai" } },
        { title: t("It does not find a note"), text: [
          t("The note is in a private or left-out folder, or the index is behind: open the index and see how many are waiting."),
        ], action: { label: t("Open the index"), index: true } },
        { title: t("The index is not built"), text: [
          t("The answer is 404 or «no such model»: the service you use has no embedding models. Open the index, then «What the index is made with», and choose another service: Elton AI, OpenRouter or a model on this computer. The assistant goes on answering through yours."),
        ], action: { label: t("Open the index"), index: true } },
        { title: t("The phone does not connect"), text: [
          t("On the computer, «Phone» must be on and Obsidian open; a new device has to be allowed with «Allow». No Elton AI key — no phone."),
        ], action: { label: t("Open Connections"), tab: "connector" } },
        { title: t("Still stuck?"), text: [
          t("Write to @elton_feedback_bot in Telegram — a plain message is enough, a screenshot helps. Every one is read."),
        ], action: { label: t("Write to the bot"), feedback: true } },
      ],
    },
  ];
}

/** Has every page of this chapter been seen? */
function guideIsRead(s, id) { return (s.guideRead || []).includes(id); }

/** The Guide tab: progress, the way in, and the chapters as cards. */
function guideScreen(c, plugin, onChange) {
  const s = plugin.settings;
  const list = guideChapters();
  const read = list.filter((ch) => guideIsRead(s, ch.id)).length;

  const top = c.createDiv({ cls: "oa-guide-top" });
  top.createDiv({ cls: "oa-lead", text: t("Everything the assistant can do, chapter by chapter. One idea to a page — flip through, try the phrases, jump to the setting it talks about.") });
  const prog = top.createDiv({ cls: "oa-guide-prog" });
  prog.createDiv({ cls: "oa-guide-prog-text", text: t("Read: {0} of {1}", read, list.length) });
  const track = prog.createDiv({ cls: "oa-onb-bar" });
  track.createDiv({ cls: "oa-onb-bar-fill" }).setCssProps({ width: Math.round(100 * read / list.length) + "%" });

  const acts = top.createDiv({ cls: "oa-home-acts" });
  const next = list.findIndex((ch) => !guideIsRead(s, ch.id));
  const go = acts.createEl("button", { cls: "mod-cta", text: read === 0 ? t("Start reading") : next >= 0 ? t("Continue: {0}", list[next].title) : t("Read again from the start") });
  go.onclick = () => new GuideModal(plugin.app, plugin, Math.max(0, next), onChange).open();
  const tour = acts.createEl("button", { text: t("Quick setup (welcome)") });
  tour.onclick = () => new OnboardingModal(plugin.app, plugin).open();

  const grid = c.createDiv({ cls: "oa-guide-grid" });
  list.forEach((ch, i) => {
    const done = guideIsRead(s, ch.id);
    const el = clickable(grid.createDiv({ cls: "oa-guide-ch" + (done ? " is-read" : "") }));
    setIcon(el.createDiv({ cls: "oa-guide-ch-icon" }), ch.icon);
    const b = el.createDiv({ cls: "oa-guide-ch-body" });
    b.createDiv({ cls: "oa-guide-ch-title", text: `${i + 1}. ${ch.title}` });
    b.createDiv({ cls: "oa-guide-ch-sub", text: ch.sub });
    const meta = el.createDiv({ cls: "oa-guide-ch-meta" });
    if (done) setIcon(meta, "check");
    else meta.setText(t("{0} p.", ch.pages.length));
    el.onclick = () => new GuideModal(plugin.app, plugin, i, onChange).open();
  });
}

class GuideModal extends Modal {
  constructor(app, plugin, chapter = 0, onClose = null) {
    super(app);
    this.plugin = plugin;
    this.ch = chapter;
    this.page = 0;
    this.done = onClose;
  }

  onOpen() {
    this.modalEl.addClass("oa-onb-modal");
    this.modalEl.addClass("oa-guide-modal");
    const key = (k, dir) => this.scope.register([], k, (e) => {
      if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      e.preventDefault(); this.flip(dir);
    });
    key("ArrowRight", 1);
    key("ArrowLeft", -1);
    this.draw();
  }

  onClose() {
    this.contentEl.empty();
    if (this.done) this.done();
  }

  async markRead(id) {
    const s = this.plugin.settings;
    if (guideIsRead(s, id)) return;
    s.guideRead = (s.guideRead || []).concat([id]);
    await this.plugin.saveSettings();
  }

  /** Pages run on across chapters: the last page of one leads to the next. */
  flip(dir) {
    const list = guideChapters();
    const pages = list[this.ch].pages.length;
    const p = this.page + dir;
    if (p >= pages) {
      this.markRead(list[this.ch].id);
      if (this.ch + 1 >= list.length) { this.close(); return; }
      this.ch++; this.page = 0;
    } else if (p < 0) {
      if (this.ch === 0) return;
      this.ch--; this.page = list[this.ch].pages.length - 1;
    } else this.page = p;
    this.draw();
  }

  /** Leave the guide for the place a page talks about. */
  act(a) {
    const P = this.plugin;
    this.close();
    if (a.feedback) { openFeedback(); return; }
    if (a.index) { new IndexModal(this.app, P).open(); return; }
    if (a.panel) { try { this.app.setting.close(); } catch { /* not open */ } P.activateView(); return; }
    if (a.tab) { P.openSettings(); if (P.settingTab) P.settingTab.go(a.tab); }
  }

  async tryPhrase(text) {
    this.close();
    try { this.app.setting.close(); } catch { /* not open */ }
    const v = await this.plugin.activateView();
    if (v && v.input) {
      v.input.value = text;
      v.input.focus();
      try { v.input.setSelectionRange(text.length, text.length); } catch { /* not a text field */ }
    }
  }

  draw() {
    const c = this.contentEl;
    c.empty();
    const list = guideChapters();
    const ch = list[this.ch];
    const pg = ch.pages[this.page];
    const lastOfAll = this.ch === list.length - 1 && this.page === ch.pages.length - 1;
    const lastOfCh = this.page === ch.pages.length - 1;

    const card = c.createDiv({ cls: "oa-onb-card oa-guide-card oa-onb-anim" });
    const crumb = card.createDiv({ cls: "oa-guide-crumb" });
    setIcon(crumb.createSpan({ cls: "oa-guide-crumb-icon" }), ch.icon);
    crumb.createSpan({ text: t("Chapter {0} of {1} · {2}", this.ch + 1, list.length, ch.title) });

    const hero = card.createDiv({ cls: "oa-onb-hero" });
    hero.createDiv({ cls: "oa-onb-title", text: pg.title });
    const body = hero.createDiv({ cls: "oa-onb-body" });
    pg.text.forEach((p) => body.createEl("p", { text: p }));

    if (pg.try && pg.try.length) {
      const box = card.createDiv({ cls: "oa-guide-try" });
      box.createDiv({ cls: "oa-guide-try-label", text: t("Try it — a tap puts it into the panel, unsent:") });
      const row = box.createDiv({ cls: "oa-guide-try-row" });
      for (const phrase of pg.try) {
        const b = row.createEl("button", { cls: "oa-guide-phrase", text: `«${phrase.trim()}»` });
        b.onclick = () => this.tryPhrase(phrase);
      }
    }
    if (pg.action) {
      const a = card.createDiv({ cls: "oa-guide-action" });
      const b = a.createEl("button", { text: pg.action.label + " ›" });
      b.onclick = () => this.act(pg.action);
    }

    const dots = c.createDiv({ cls: "oa-onb-dots" });
    ch.pages.forEach((_, i) => {
      const d = dots.createDiv({ cls: "oa-onb-dot" + (i === this.page ? " is-on" : "") });
      d.setAttr("aria-label", t("Step {0}", i + 1));
      d.onclick = () => { this.page = i; this.draw(); };
    });

    const nav = c.createDiv({ cls: "oa-onb-nav" });
    const prev = nav.createEl("button", { cls: "oa-onb-prev", text: "‹ " + t("Back") });
    prev.disabled = this.ch === 0 && this.page === 0;
    prev.onclick = () => this.flip(-1);
    nav.createDiv({ cls: "oa-onb-counter", text: `${this.page + 1} / ${ch.pages.length}` });
    const next = nav.createEl("button", {
      cls: "mod-cta oa-onb-next",
      text: lastOfAll ? t("Done") : lastOfCh ? t("Next chapter") + " ›" : t("Next") + " ›",
    });
    next.onclick = () => this.flip(1);

    const out = c.createDiv({ cls: "oa-onb-skip", text: t("Close the guide") });
    out.onclick = () => this.close();
  }
}
