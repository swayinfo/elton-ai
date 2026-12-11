/* ============================================================
 *  Conversation history (5.0)
 *
 *  Each panel conversation is a note in the conversations folder,
 *  and the note is the source of truth: the history list reads
 *  those notes, and picking one loads it back into the chat to
 *  carry on — in the same note.
 *
 *  Before 5.0 the note to write to was chosen once per Obsidian
 *  session and never let go, so «+» wrote the next conversation
 *  over the previous one, and only the last twenty messages were
 *  ever written at all. The current note is now a setting: «+»
 *  clears it, a restart keeps it, loading an old one sets it.
 *
 *  The first line of a note is an HTML comment with the speakers'
 *  names: hidden in reading view, and not a property — properties
 *  are typed vault-wide, and a stray one is someone else's mess.
 * ========================================================== */

const CONV_MARK = "elton-ai:conversation";

function convFolder(plugin) {
  return normalizePath(plugin.settings.conversationFolder || t("Assistant conversations"));
}

function convSpeakers(plugin) {
  const s = plugin.settings;
  return { user: s.userName || t("You"), assistant: s.assistantName || "Elton AI" };
}

/** Messages → the text of a note. */
function conversationToNote(messages, meta) {
  const head = `<!-- ${CONV_MARK} ${JSON.stringify(meta)} -->`;
  const body = messages
    .map((m) => `**${m.role === "user" ? meta.user : meta.assistant}:** ${String(m.content || "").trim()}`)
    .join("\n\n");
  return head + "\n\n" + body + "\n";
}

/**
 * The text of a note → messages.
 *
 * Notes saved before 5.0 carry no names, and either name may have been
 * changed since: the first speaker to appear is the person, the second is
 * the assistant. Only those two labels split the text, so an answer with a
 * bold «**Important:**» paragraph inside stays one answer.
 */
function noteToConversation(text, fallback = {}) {
  let src = String(text || "").replace(/\r\n/g, "\n");
  let meta = null;
  const m = src.match(/^\s*<!--\s*elton-ai:conversation\s+(\{.*?\})\s*-->\s*/);
  if (m) {
    try { meta = JSON.parse(m[1]); } catch { meta = null; }
    src = src.slice(m[0].length);
  }
  src = src.replace(/^---\n[\s\S]*?\n---\n+/, "");

  let user = meta && meta.user;
  let assistant = meta && meta.assistant;
  if (!user || !assistant) {
    const labels = [];
    const re = /(?:^|\n\n)\*\*([^*\n]{1,60}):\*\* /g;
    let x;
    while ((x = re.exec(src)) && labels.length < 2) if (!labels.includes(x[1])) labels.push(x[1]);
    user = user || labels[0] || fallback.user;
    assistant = assistant || labels[1] || fallback.assistant;
  }
  if (!user) return null;

  const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const who = assistant && assistant !== user ? `${esc(user)}|${esc(assistant)}` : esc(user);
  const re = new RegExp(`(?:^|\\n\\n)\\*\\*(${who}):\\*\\* `, "g");
  const cuts = [];
  let y;
  while ((y = re.exec(src))) cuts.push({ at: y.index, start: y.index + y[0].length, who: y[1] });
  const messages = cuts.map((c, i) => ({
    role: c.who === user ? "user" : "assistant",
    content: src.slice(c.start, i + 1 < cuts.length ? cuts[i + 1].at : src.length).trim(),
  })).filter((x) => x.content);
  return { meta: Object.assign({ user, assistant }, meta || {}), messages };
}

/** «12 messages» in either language, with Russian's three forms. */
function messageCount(n) {
  if (LANG !== "ru") return n === 1 ? t("{0} message", n) : t("{0} messages", n);
  const k = n % 10;
  const h = n % 100;
  if (k === 1 && h !== 11) return t("{0} message", n);
  if (k >= 2 && k <= 4 && (h < 12 || h > 14)) return t("{0} messages·few", n);
  return t("{0} messages", n);
}

/** «Today», «Yesterday», or the date — the headings of the history list. */
function dayLabel(ms) {
  const d = new Date(ms);
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 864e5);
  if (days === 0) return t("Today");
  if (days === 1) return t("Yesterday");
  const opts = { day: "numeric", month: "long" };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString(LANG === "ru" ? "ru-RU" : "en-US", opts);
}

class ConversationStore {
  constructor(plugin) { this.plugin = plugin; }

  get app() { return this.plugin.app; }

  files() {
    const folder = convFolder(this.plugin);
    return this.app.vault.getMarkdownFiles()
      .filter((f) => f.path.startsWith(folder + "/"))
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
  }

  /** Every saved conversation, newest first: title, size, when. */
  async list(limit = 300) {
    const out = [];
    const fb = convSpeakers(this.plugin);
    for (const f of this.files().slice(0, limit)) {
      let text = "";
      try { text = await this.app.vault.cachedRead(f); } catch { continue; }
      const conv = noteToConversation(text, fb);
      if (!conv || !conv.messages.length) continue;
      const first = conv.messages.find((m) => m.role === "user") || conv.messages[0];
      const words = splitEmbeds(first.content);
      const title = (words.text || (words.paths.length ? "🖼 " + t("Picture") : "")).replace(/\s+/g, " ").trim();
      out.push({
        file: f,
        title: title.length > 90 ? title.slice(0, 88).replace(/\s+\S*$/, "") + "…" : title,
        count: conv.messages.length,
        at: f.stat.mtime,
        hay: (f.basename + " " + conv.messages.map((m) => m.content).join(" ")).toLowerCase(),
      });
    }
    return out;
  }

  async load(file) {
    const text = await this.app.vault.cachedRead(file);
    return noteToConversation(text, convSpeakers(this.plugin));
  }
}

/**
 * The history list, laid over the chat inside the panel — the way chat apps
 * do it, rather than a window on top of everything.
 */
function historyPanel(view, host) {
  const plugin = view.plugin;
  const s = plugin.settings;
  const box = host.createDiv({ cls: "oa-hist" });
  const close = () => { box.remove(); view.histEl = null; };
  view.histEl = box;

  const head = box.createDiv({ cls: "oa-hist-head" });
  const back = head.createEl("button", { cls: "oa-icon-btn", attr: { "aria-label": t("Back to the chat") } });
  setIcon(back, "arrow-left");
  back.onclick = close;
  head.createDiv({ cls: "oa-hist-title", text: t("Conversations") });
  const fresh = head.createEl("button", { cls: "oa-hist-new" });
  setIcon(fresh.createSpan(), "plus");
  fresh.createSpan({ text: t("New") });
  fresh.onclick = () => { close(); view.newConversation(); };

  if (!s.saveConversations) {
    const off = box.createDiv({ cls: "oa-hist-empty" });
    setIcon(off.createDiv({ cls: "oa-hist-empty-icon" }), "history");
    off.createDiv({ cls: "oa-hist-empty-title", text: t("Conversations are not saved") });
    off.createDiv({ text: t("Turn saving on, and each conversation becomes a note in your vault — and comes back here, to read or to carry on.") });
    const on = off.createEl("button", { cls: "mod-cta", text: t("Save conversations") });
    on.onclick = async () => {
      s.saveConversations = true;
      await plugin.saveSettings();
      if (view.messages.length) await plugin.saveConversation(view.messages);
      close();
      historyPanel(view, host);
    };
    return box;
  }

  const search = box.createDiv({ cls: "oa-hist-search" });
  setIcon(search.createSpan({ cls: "oa-hist-search-icon" }), "search");
  const q = search.createEl("input", { type: "search", attr: { placeholder: t("Search conversations") } });
  const list = box.createDiv({ cls: "oa-hist-list" });
  list.createDiv({ cls: "oa-hist-note", text: t("Reading…") });
  const foot = box.createDiv({ cls: "oa-hist-foot" });
  foot.appendText(t("Folder: {0}", convFolder(plugin)));

  let items = [];
  const paint = () => {
    list.empty();
    const needle = q.value.trim().toLowerCase();
    const shown = needle ? items.filter((x) => x.hay.includes(needle)) : items;
    if (!shown.length) {
      list.createDiv({ cls: "oa-hist-note", text: items.length ? t("Nothing found.") : t("No saved conversations yet. Each new one appears here once it has an answer.") });
      return;
    }
    let day = "";
    for (const it of shown) {
      const d = dayLabel(it.at);
      if (d !== day) { day = d; list.createDiv({ cls: "oa-hist-day", text: d }); }
      const cur = it.file.path === s.convPath;
      const row = clickable(list.createDiv({ cls: "oa-hist-item" + (cur ? " is-current" : "") }));
      const body = row.createDiv({ cls: "oa-hist-body" });
      body.createDiv({ cls: "oa-hist-name", text: it.title });
      const time = new Date(it.at).toLocaleTimeString(LANG === "ru" ? "ru-RU" : "en-US", { hour: "2-digit", minute: "2-digit" });
      body.createDiv({ cls: "oa-hist-meta", text: [time, messageCount(it.count), cur ? t("open now") : ""].filter(Boolean).join(" · ") });
      const open = row.createEl("button", { cls: "oa-icon-btn oa-hist-open", attr: { "aria-label": t("Open the note") } });
      setIcon(open, "file-text");
      open.onclick = (e) => {
        e.stopPropagation();
        plugin.app.workspace.getLeaf(true).openFile(it.file);
      };
      row.onclick = async () => {
        if (cur) { close(); return; }
        if (await view.loadConversation(it.file)) close();
      };
    }
  };
  q.addEventListener("input", paint);
  q.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } });
  plugin.conversations.list().then((x) => { items = x; if (box.isConnected) paint(); })
    .catch(() => { list.empty(); list.createDiv({ cls: "oa-hist-note", text: t("Could not read the conversations folder.") }); });
  if (!isPhone()) window.setTimeout(() => q.focus(), 50);
  return box;
}
