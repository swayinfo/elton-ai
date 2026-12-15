const assert = require("assert");
const { createHash } = require("crypto");
const { EventEmitter } = require("events");
const H = require("./harness");

function viewFixture(T, settings = {}) {
  const app = H.fakeApp();
  const files = {
    open: new H.TFile("allowed/open.md"),
    linked: new H.TFile("allowed/linked.md"),
    context: new H.TFile("allowed/context.md"),
    secret: new H.TFile("private/secret.md"),
  };
  const bodies = { open: "123456789012345", linked: "Я🙂!?", context: "**ABCDE**", secret: "SECRET CONTENT" };
  const reads = [];
  app.vault.getRoot = () => ({ children: [] });
  app.vault.getMarkdownFiles = () => Object.values(files);
  app.vault.getAbstractFileByPath = (path) => Object.values(files).find((f) => f.path === path) || null;
  app.vault.cachedRead = async (file) => { reads.push(file.path); return bodies[file.basename]; };
  app.metadataCache.getFirstLinkpathDest = (name, source) => { assert.strictEqual(source, ""); return files[name] || null; };
  for (const source of [app.workspace, app.vault, app.metadataCache]) {
    const events = new EventEmitter();
    source.on = (name, callback) => { events.on(name, callback); return { name, callback }; };
    source.offref = ({ name, callback }) => events.off(name, callback);
    source.emit = events.emit.bind(events);
    source.listenerCount = events.listenerCount.bind(events);
  }
  const local = new Map();
  app.loadLocalStorage = (key) => local.get(key);
  app.saveLocalStorage = (key, value) => local.set(key, value);
  const plugin = {
    app,
    lastNote: files.open,
    settings: {
      ...T.DEFAULT_SETTINGS, viewMode: "chat", voiceEnabled: false, streamReplies: false,
      saveConversations: false, vaultMap: false, fastModel: "", _skillIndex: [], scenarios: [],
      openNoteLimit: 10, readNoteLimit: 4, contextNoteLimit: 12, privateFolders: "private",
      ...settings,
    },
    canAnswer: () => true,
    speaker: { stop() {} }, ambience: { stop() {} }, recorder: { stop() {} },
    forgetConversationNote: async () => {},
  };
  plugin.vault = new T.VaultBridge(plugin);
  const view = new T.AssistantView({}, plugin);
  const doc = new DOMParser().parseFromString("<html><body></body></html>", "text/html");
  function decorate(el) {
    el.createEl = (tag, { cls, text, attr } = {}) => {
      const child = decorate(doc.createElement(tag));
      if (cls) child.className = cls;
      if (text) child.textContent = text;
      for (const [name, value] of Object.entries(attr || {})) child.setAttribute(name, value);
      el.appendChild(child);
      return child;
    };
    el.createDiv = (opts) => el.createEl("div", opts);
    el.createSpan = (opts) => el.createEl("span", opts);
    el.empty = () => el.replaceChildren();
    el.addClass = (...names) => el.classList.add(...names);
    el.removeClass = (...names) => el.classList.remove(...names);
    el.hasClass = (name) => el.classList.contains(name);
    el.toggleClass = (name, on) => el.classList.toggle(name, on);
    el.setAttr = (name, value) => el.setAttribute(name, value);
    el.setText = (text) => { el.textContent = text; };
    el.appendText = (text) => el.append(text);
    el.setCssStyles = (styles) => Object.assign(el.style, styles);
    el.setCssProps = (props) => { for (const [name, value] of Object.entries(props)) el.style.setProperty(name, value); };
    if (el.localName === "textarea") el.value = "";
    return el;
  }
  view.app = app;
  view.contentEl = decorate(doc.body);
  view.messages = [{ role: "user", content: "Previous question" }, { role: "assistant", content: "Previous answer" }];
  return { app, view, plugin, files, bodies, reads, doc };
}

function requestFingerprint(request) {
  // The prompt includes today's date. Everything else, including tools and token budget, is compared.
  return createHash("sha256").update(JSON.stringify(request).replace(/Today is \d{2}-\d{2}-\d{4}/g, "Today is DD-MM-YYYY")).digest("hex");
}

const LINKED_DRAFT = "Explain [[linked#Section|alias]] [[linked]]";
const LINKED_REQUEST = "369da36ee76b01953ab3ab2ed2838fb7b248d97914044b194d39bfa2a4cefe2f";

async function checkPanelRequests(T) {
  const platform = H.OBSIDIAN_STUB.Platform;
  const { isDesktopApp, isWin } = platform;
  const previousRequire = window.require;
  let capture;
  let cliFiles;
  window.require = (name) => {
    if (name === "fs") return {
      statSync: () => ({ isFile: () => true }),
      mkdtempSync: () => "fake-cli-cwd",
      writeFileSync: (file, data) => { cliFiles[file.replaceAll("\\", "/")] = data; },
      rmSync() {},
    };
    if (name === "child_process") return {
      execFile: (_bin, _args, _options, cb) => cb(null, ""),
      spawn: (bin, args) => {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        child.stdout.setEncoding = child.stderr.setEncoding = () => {};
        child.stdin = new EventEmitter();
        child.stdin.end = (input) => {
          if (args[0] === "exec" || args[0] === "-p") {
            capture({ bin, args: args.map((arg) => arg.replaceAll("\\", "/")), input, files: cliFiles });
          }
          const output = args[0] === "--version" ? "1.2.3" : args[0] === "auth" ? '{"loggedIn":true}'
            : bin === "claude-fake.exe" ? '{"type":"result","result":"Done."}'
            : '{"type":"item.completed","item":{"type":"agent_message","text":"Done."}}';
          queueMicrotask(() => { child.stdout.emit("data", output + "\n"); child.emit("close", 0); });
        };
        return child;
      },
    };
    return require(name);
  };
  platform.isDesktopApp = platform.isWin = true;
  // Complete arguments captured on cfeae26 for fixed notes, settings and history.
  const cases = [
    ["chat", "", "Explain", {}, "59bb41e0126fc858bfd1e957d4e28d29abff232b5fe217e1569d4bce34593cf7"],
    ["chat", "", LINKED_DRAFT, {}, LINKED_REQUEST],
    ["chat", "", LINKED_DRAFT, {}, LINKED_REQUEST, "pending"],
    ["chat", "", LINKED_DRAFT, {}, LINKED_REQUEST, "failed"],
    ["chat", "", "Explain [[linked]] [[secret]]", { canRead: false }, "479ea90e16b6baec85e61fe5855545aef37c8f5a49b811e170735cb079660477"],
    ["chat", "", "Explain [[linked]] [[secret]]", { scopeMode: "exclude", scopeFolders: "allowed" }, "f98bdec0ab89385561cc3f04dbd49ee02a9a82418b4eec4bcde50471461cea8c"],
    ["reactor", "", "Explain [[linked]]", {}, "08d62ad76499411a819141379b42271d929c89f824f1a3b3585569a378a27a62"],
    ["chat", "codex", "Explain [[linked]] [[secret]]", {}, "e001c3e52fb23ef372d21cb00a5f464ed42c7f87be09e6476b0b015f04a6fcdf"],
    ["chat", "claude", "Explain [[linked]] [[secret]]", {}, "127b2b516a4d349f94b542b5e925a2fc0f3862f12cca61815b1f6dd0a98524bd"],
  ];
  try {
    for (const [viewMode, engine, draft, access, expected, warningState] of cases) {
      const { app, view, plugin, files, doc } = viewFixture(T, {
        viewMode, engine, enginePath: { [engine]: engine + "-fake.exe" }, ...access,
      });
      plugin.settings.contextNote = files.context.path;
      const requests = [];
      capture = (request) => requests.push(requestFingerprint(request));
      cliFiles = {};
      plugin.ai = { chat: async (messages, options) => { capture({ messages, options }); return { content: "Done." }; } };
      plugin.mcp = { ensure: async () => {}, register: () => "test-token", unregister() {}, url: () => "http://localhost/mcp/test-token" };
      view.render();
      try {
        view.input.value = draft;
        if (warningState) {
          const cachedRead = app.vault.cachedRead;
          let rejectRead;
          app.vault.cachedRead = (file) => file === files.linked
            ? new Promise((_resolve, reject) => { rejectRead = reject; }) : cachedRead(file);
          view.input.dispatchEvent(new doc.defaultView.Event("input"));
          await waitFor(() => rejectRead, "The linked note is being read for the warning");
          if (warningState === "failed") {
            rejectRead(new Error("Cannot read the linked note"));
            await new Promise(setImmediate);
            assert.deepStrictEqual(warningLines(view), []);
          }
          try { await view.contentEl.querySelector(".oa-chat-send").onclick(); }
          finally { rejectRead(new Error("End the test read")); }
        } else {
          await view.sendTyped();
        }
        assert.deepStrictEqual(requests, [expected], `${engine || "API"} via ${viewMode}: ${draft} ${JSON.stringify(access)} ${warningState || ""}`);
        assert.strictEqual(view.messages.at(-1).content, "Done.");
      } finally { await view.onClose(); }
    }
  } finally {
    Object.assign(platform, { isDesktopApp, isWin });
    window.require = previousRequire;
  }
}

async function waitFor(check, description) {
  const deadline = Date.now() + 3000;
  while (!check() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  assert(check(), description);
}

function warningLines(view) {
  return Array.from(view.contentEl.querySelectorAll(".oa-chat-note-warning > div"), (line) => line.textContent);
}

async function checkWarningUi(T) {
  const { app, view, plugin, files, bodies, reads, doc } = viewFixture(T);
  const s = plugin.settings;
  const total = (size, threshold) => `Notes together exceed the threshold (${size} characters after individual limits, threshold ${threshold}).`;
  const open = "Open note «open» exceeds its limit (15 characters, limit 10).";
  let completed = 0;
  const calculate = view.noteLimitWarnings.bind(view);
  view.noteLimitWarnings = async (notes) => {
    const lines = await calculate(notes);
    completed++;
    return lines;
  };
  const refresh = async (action, expected) => {
    const before = completed;
    await action();
    await waitFor(() => completed > before, "The warning was recalculated");
    assert.deepStrictEqual(warningLines(view), expected);
  };
  const type = (value) => {
    view.input.value = value;
    view.input.dispatchEvent(new doc.defaultView.Event("input"));
  };
  app.saveLocalStorage(view.draftKey(), "[[linked#Section|alias]]");
  try {
    await refresh(() => view.render(), [open, total(14, 12)]);
    const warning = view.contentEl.querySelector(".oa-chat-note-warning");
    assert.strictEqual(warning.previousElementSibling, view.noteEl);
    assert(view.noteEl.textContent.includes("On screen: open"));
    const refreshButton = view.noteEl.querySelector(".oa-note-refresh");
    assert.strictEqual(refreshButton.getAttribute("aria-label"), "Re-read the note on screen");
    await refresh(() => refreshButton.onclick(), [open, total(14, 12)]);

    await refresh(() => { view.input.value = ""; view.afterInputChange(); }, [open]);
    await refresh(() => { s.contextNoteLimit = 10; }, [open]); // The capped total equals the threshold.
    await refresh(() => {
      bodies.open = bodies.linked = "123456";
      s.readNoteLimit = 6;
      type("[[linked]]");
    }, [total(12, 10)]);
    await refresh(() => type(""), []);
    await refresh(() => type("[[linked]]"), [total(12, 10)]);
    await refresh(() => { bodies.linked = "1"; app.vault.emit("modify", files.linked); }, []);
    await refresh(() => { bodies.linked = "123456"; app.vault.emit("modify", files.linked); }, [total(12, 10)]);
    await refresh(() => { s.contextNoteLimit = 12; }, []);
    const active = files.open;
    const beforeDelete = reads.length;
    await refresh(() => {
      delete files.open;
      app.vault.emit("delete", active);
    }, []);
    assert.deepStrictEqual(reads.slice(beforeDelete), [files.linked.path]);
    await refresh(() => { files.open = active; app.vault.emit("create", active); }, []);

    const previousReads = reads.length;
    await refresh(() => {
      app.workspace.getActiveFile = () => files.linked;
      s.contextNote = files.linked.path;
      s.contextNoteLimit = 4;
      s.openNoteLimit = 7;
      s.readNoteLimit = 10;
      bodies.linked = "**ABCDE**";
      const resolve = app.metadataCache.getFirstLinkpathDest;
      app.metadataCache.getFirstLinkpathDest = (name, source) => resolve(name === "alias" ? "linked" : name, source);
      type("[[linked#Section|label]] [[alias]]");
      view.updateNoteChip();
    }, [
      "Permanent context «linked» exceeds its limit (5 characters, limit 4).",
      "Open note «linked» exceeds its limit (9 characters, limit 7).",
      total(20, 4),
    ]);
    assert.deepStrictEqual(reads.slice(previousReads), [files.linked.path]);
    assert(view.noteEl.textContent.includes("On screen: linked"));
    await refresh(() => T.setLang("ru"), [
      "Постоянный контекст «linked» превышает свой лимит (5 симв., лимит 4).",
      "Открытая заметка «linked» превышает свой лимит (9 симв., лимит 7).",
      "Заметки вместе превышают порог (20 симв. после индивидуальных лимитов, порог 4).",
    ]);
    await refresh(() => {
      T.setLang("en");
      s.contextNote = files.context.path;
      s.contextNoteLimit = 3;
      bodies.context = "**ABC**";
      plugin.lastNote = null;
      app.workspace.getActiveFile = () => null;
      type("");
      view.updateNoteChip();
    }, []);
    await refresh(() => {
      s.contextNote = "";
      s.contextNoteLimit = s.readNoteLimit = 2;
      bodies.linked = "Я🙂";
      type("[[linked]]");
    }, []);
    await refresh(() => { bodies.linked += "!"; app.vault.emit("modify", files.linked); }, [
      "Linked note «linked» exceeds its limit (3 characters, limit 2).",
    ]);

    const resolve = app.metadataCache.getFirstLinkpathDest;
    await refresh(() => { app.metadataCache.getFirstLinkpathDest = () => null; app.metadataCache.emit("resolved"); }, []);
    await refresh(() => { app.metadataCache.getFirstLinkpathDest = resolve; app.metadataCache.emit("resolved"); }, [
      "Linked note «linked» exceeds its limit (3 characters, limit 2).",
    ]);
    const accessibleReads = reads.length;
    await refresh(() => {
      s.contextNote = files.secret.path;
      plugin.lastNote = files.secret;
      type("[[secret]]");
      view.updateNoteChip();
    }, []);
    await refresh(() => {
      s.scopeMode = "exclude";
      s.scopeFolders = "allowed";
      s.contextNote = files.context.path;
      plugin.lastNote = files.open;
      type("[[linked]]");
      view.updateNoteChip();
    }, []);
    await refresh(() => { s.scopeMode = "all"; s.canRead = false; }, []);
    assert.strictEqual(reads.length, accessibleReads);

    await refresh(() => {
      s.canRead = true;
      s.contextNote = "";
      plugin.lastNote = null;
      app.saveLocalStorage(view.draftKey(), "");
      // The clear has no input event, just like sendTyped's reset.
      view.input.value = "";
    }, []);
    await refresh(() => view.newConversation(), []);
    assert.strictEqual(app.vault.listenerCount("modify"), 1);
    s.viewMode = "reactor";
    view.render();
    assert.strictEqual(view.contentEl.querySelector(".oa-chat-note-warning"), null);
    assert(view.contentEl.querySelector(".oa-note-refresh"));
    assert.strictEqual(app.vault.listenerCount("modify"), 0);
    assert.strictEqual(app.metadataCache.listenerCount("resolved"), 0);
  } finally { T.setLang("en"); await view.onClose(); }
}

async function checkStaleWarnings(T) {
  const { app, view, plugin, files, doc } = viewFixture(T, { readNoteLimit: 2 });
  plugin.lastNote = null;
  const pending = [];
  app.vault.cachedRead = () => new Promise((resolve) => pending.push(resolve));
  const change = (draft) => {
    view.input.value = draft;
    view.input.dispatchEvent(new doc.defaultView.Event("input"));
  };
  view.render();
  try {
    change("[[linked]]");
    await waitFor(() => pending.length === 1, "The older calculation started");
    change("[[context]]");
    await waitFor(() => pending.length === 2, "The newer calculation started");
    pending[1]("new");
    await waitFor(() => warningLines(view)[0]?.includes(files.context.basename), "The newer result is visible");
    pending[0]("outdated");
    await new Promise(setImmediate);
    assert.deepStrictEqual(warningLines(view), ["Linked note «context» exceeds its limit (3 characters, limit 2)."]);

    change("[[linked]]");
    await waitFor(() => pending.length === 3, "The calculation for the old conversation started");
    app.saveLocalStorage(view.draftKey(), "");
    await view.newConversation();
    pending[2]("from the previous conversation");
    await new Promise(setImmediate);
    assert.deepStrictEqual(warningLines(view), []);

    change("[[linked]]");
    await waitFor(() => pending.length === 4, "The calculation before disabling access started");
    plugin.settings.privateFolders = "allowed";
    pending[3]("no longer accessible");
    await new Promise(setImmediate);
    assert.deepStrictEqual(warningLines(view), []);
    plugin.settings.privateFolders = "";
    app.metadataCache.emit("resolved");
    await waitFor(() => pending.length === 5, "The calculation before closing started");
    await view.onClose();
    pending[4]("from the closed panel");
    await new Promise(setImmediate);
    assert.deepStrictEqual(warningLines(view), []);
    assert.strictEqual(app.vault.listenerCount("modify"), 0);
  } finally { await view.onClose(); }
}

async function checkWarningDuringUnrelatedChanges(T) {
  const { app, view, reads, files, bodies } = viewFixture(T, { contextNote: "Missing.md" });
  const vaultFiles = Object.values(files).concat(
    Array.from({ length: 20000 }, (_, i) => new H.TFile(`archive/note-${i}.md`)),
  );
  const unrelated = vaultFiles.at(-1);
  let scans = 0;
  app.vault.getMarkdownFiles = () => { scans++; return vaultFiles; };
  app.saveLocalStorage(view.draftKey(), "[[linked]]");
  view.render();
  let sync;
  try {
    for (let i = 0; i < 100; i++) {
      app.vault.emit("create", unrelated);
      app.vault.emit("delete", unrelated);
      app.vault.emit("rename", unrelated, unrelated.path);
      app.metadataCache.emit("resolved");
    }
    assert.strictEqual(scans, 1, "The sync burst does not scan the vault in event handlers");
    await waitFor(() => warningLines(view).length === 2, "The warning appears after the sync burst");
    assert.strictEqual(scans, 2, "The sync burst rechecks note targets once");
    let syncStarted = false;
    sync = setInterval(() => {
      app.vault.emit("create", unrelated);
      app.vault.emit("modify", unrelated);
      app.metadataCache.emit("resolved");
      syncStarted = true;
    }, 15);
    await waitFor(() => syncStarted, "Unrelated sync events have started");
    bodies.open += "6";
    app.vault.emit("modify", files.open);
    await waitFor(
      () => warningLines(view)[0] === "Open note «open» exceeds its limit (16 characters, limit 10).",
      "Unrelated sync events cannot postpone the updated warning",
    );
    const shown = warningLines(view);
    const before = reads.length;
    app.vault.emit("modify", unrelated);
    assert.deepStrictEqual(warningLines(view), shown);
    assert.strictEqual(reads.length, before);

    bodies.linked = "1";
    app.vault.emit("modify", files.linked);
    await waitFor(() => warningLines(view).length === 1, "The linked note still refreshes during sync");
    assert.strictEqual(warningLines(view)[0], shown[0]);

    // A rename can change which file a draft link resolves to.
    app.metadataCache.getFirstLinkpathDest = () => files.open;
    const oldPath = files.linked.path;
    files.linked.path = "allowed/moved.md";
    files.linked.basename = "moved";
    app.vault.emit("rename", files.linked, oldPath);
    await waitFor(() => warningLines(view).length === 3, "The new link target is included during sync");
    assert(warningLines(view)[1].includes("Linked note «open»"));
  } finally { clearInterval(sync); await view.onClose(); }
}

async function checkRestoredDraftAfterStaleWarning(T) {
  const { app, view, plugin, doc } = viewFixture(T, { readNoteLimit: 2 });
  plugin.lastNote = null;
  const pending = [];
  app.vault.cachedRead = () => new Promise((resolve) => pending.push(resolve));
  // Keep the observer from seeing the empty field before the draft is restored.
  const observe = window.setInterval;
  window.setInterval = () => undefined;
  try { view.render(); }
  finally { window.setInterval = observe; }
  const paste = () => {
    view.input.value = "[[linked]]";
    view.input.dispatchEvent(new doc.defaultView.Event("input"));
  };
  try {
    paste();
    await waitFor(() => pending.length === 1, "The original draft is being checked");
    view.input.value = ""; // Sending clears the field without an input event.
    pending[0]("outdated");
    await new Promise(setImmediate);
    assert.deepStrictEqual(warningLines(view), []);

    paste();
    await waitFor(() => pending.length === 2, "Pasting the same draft starts a new check");
    pending[1]("new");
    await waitFor(() => warningLines(view).length === 1, "The restored draft shows a warning");
    assert.deepStrictEqual(warningLines(view), ["Linked note «linked» exceeds its limit (3 characters, limit 2)."]);
  } finally { await view.onClose(); }
}

async function checkCloseDuringConversationLoad(T) {
  const { app, view, plugin, files, reads } = viewFixture(T);
  let finishLoad;
  plugin.conversations = { load: () => new Promise((resolve) => { finishLoad = resolve; }) };
  plugin.saveSettings = async () => {};
  view.render();
  const loading = view.loadConversation(files.context);
  await view.onClose();
  try {
    finishLoad({ messages: [{ role: "user", content: "Earlier message" }], meta: { created: "2026-01-01" } });
    assert.strictEqual(await loading, true);
    for (const event of ["create", "modify", "delete", "rename"]) assert.strictEqual(app.vault.listenerCount(event), 0);
    assert.strictEqual(app.metadataCache.listenerCount("resolved"), 0);
    assert.strictEqual(view.refreshNoteLimitWarning, null);
    assert.deepStrictEqual(reads, []);
  } finally { await view.onClose(); }
}

async function checkSendingDuringWarning(T) {
  const { app, view, plugin, doc } = viewFixture(T, { readNoteLimit: 2 });
  plugin.lastNote = null;
  const pending = [];
  app.vault.cachedRead = () => new Promise((_resolve, reject) => pending.push(reject));
  const requests = [];
  const replies = [];
  plugin.ai = { chat: (messages) => {
    requests.push(messages.at(-1).content);
    return new Promise((resolve) => replies.push(() => resolve({ content: "Done." })));
  } };
  const draft = (text) => {
    view.input.value = text;
    view.input.dispatchEvent(new doc.defaultView.Event("input"));
  };
  const enter = () => {
    const event = new doc.defaultView.Event("keydown", { cancelable: true });
    event.key = "Enter";
    view.input.dispatchEvent(event);
    assert(event.defaultPrevented);
  };
  view.render();
  try {
    draft("Button [[linked]]");
    await waitFor(() => pending.length === 1, "The calculation is awaiting a read before clicking Send");
    const sent = view.contentEl.querySelector(".oa-chat-send").onclick();
    await waitFor(() => requests.length === 1, "Send reaches the model before the warning finishes");
    replies[0]();
    await sent;
    pending[0](new Error("Cannot read the linked note"));

    draft("Enter [[linked]]");
    await waitFor(() => pending.length === 2, "The calculation is awaiting a read before pressing Enter");
    enter();
    await waitFor(() => requests.length === 2, "Enter reaches the model before the warning finishes");
    draft("Queued [[linked]]");
    await waitFor(() => pending.length === 3, "The queued draft has its own calculation");
    pending[2](new Error("Cannot read the linked note"));
    await new Promise(setImmediate);
    assert.deepStrictEqual(warningLines(view), []);
    enter();
    assert.strictEqual(view.queued.length, 1);
    assert.strictEqual(requests.length, 2);
    pending[1](new Error("Older calculation failed"));
    replies[1]();
    await waitFor(() => requests.length === 3, "The queued message reaches the model after the previous reply");
    replies[2]();
    await waitFor(() => !view.busy, "The queued reply finishes");
    assert.deepStrictEqual(requests, ["Button", "Enter", "Queued"].map((kind) =>
      `${kind} [[linked]]\n\n(The notes I mean: allowed/linked.md)`));
  } finally { await view.onClose(); }
}

module.exports = async function noteLimits() {
  const { Setting } = H.OBSIDIAN_STUB;
  H.OBSIDIAN_STUB.Setting = class extends Setting {
    constructor(el) {
      super(el);
      this.settingEl = el.createDiv({ cls: "setting-item" });
    }
    setName(name) {
      this.settingEl.textContent = name;
      return super.setName(name);
    }
    setHeading() {
      this.settingEl.classList.add("setting-item-heading");
      return super.setHeading();
    }
    addText(cb) {
      return super.addText((field) => {
        field.setPlaceholder = () => field;
        cb(field);
      });
    }
  };
  let T;
  try { T = H.load(); }
  finally { H.OBSIDIAN_STUB.Setting = Setting; }
  T.setLang("en");
  const reload = async (raw) => {
    const p = new T.EltonAI(H.fakeApp());
    p.loadData = async () => raw;
    p.saveData = async () => {};
    await p.loadSettings();
    return p;
  };
  let p = await reload({ userName: "Alice" });
  assert.deepStrictEqual([p.settings.openNoteLimit, p.settings.readNoteLimit, p.settings.contextNoteLimit], [6000, 8000, 4000]);
  p = await reload({ openNoteLimit: 12, readNoteLimit: 0, contextNoteLimit: 15, userName: "Alice" });
  assert.deepStrictEqual([p.settings.openNoteLimit, p.settings.readNoteLimit, p.settings.contextNoteLimit, p.settings.userName], [12, 8000, 15, "Alice"]);
  let saved;
  p.saveSettings = async () => { saved = { ...p.settings }; };
  const tab = new T.AssistantSettingTab(p.app, p);
  tab.tabConnection = () => {};
  p.settings.saveConversations = false;
  const render = () => {
    const doc = new DOMParser().parseFromString("<html><body></body></html>", "text/html");
    const createEl = function (tag, { cls, text } = {}) {
      const el = doc.createElement(tag);
      if (cls) el.className = cls;
      if (text) el.textContent = text;
      el.createEl = createEl;
      el.createSpan = (opts) => createEl.call(el, "span", opts);
      el.setAttr = (name, value) => el.setAttribute(name, value);
      el.appendText = (value) => el.append(value);
      this.appendChild(el);
      return el;
    };
    const container = doc.body;
    container.fields = {};
    container.createDiv = (opts) => createEl.call(container, "div", opts);
    tab.tabAI(container);
    return container;
  };
  const container = render();
  const open = container.fields["Open note limit"];
  const read = container.fields["Read-on-request limit"];
  const context = container.fields["Permanent context limit"];
  const commit = async (field, value) => { field.inputEl.value = value; await field.inputEl.change(); };
  const savedLimits = () => [saved.openNoteLimit, saved.readNoteLimit, saved.contextNoteLimit];
  read.inputEl.value = "";
  for (const digit of "1000001") {
    read.inputEl.value += digit;
    if (read.inputEl.input) await read.inputEl.input();
  }
  await read.inputEl.change();
  assert.strictEqual(read.inputEl.value, "8000");
  assert.strictEqual(p.settings.readNoteLimit, 8000);
  read.inputEl.value = "";
  for (const digit of "1.5") {
    read.inputEl.value += digit;
    if (read.inputEl.input) await read.inputEl.input();
  }
  await read.inputEl.change();
  assert.strictEqual(p.settings.readNoteLimit, 8000);
  await commit(open, "1");
  assert.deepStrictEqual(savedLimits(), [1, 8000, 15]);
  await commit(read, "1000000");
  assert.deepStrictEqual(savedLimits(), [1, 1000000, 15]);
  await commit(context, "123");
  assert.deepStrictEqual(savedLimits(), [1, 1000000, 123]);
  for (const bad of ["", "1.5", "0", "1000001", "-1"]) {
    await commit(read, bad);
    assert.strictEqual(read.inputEl.value, "1000000");
  }
  open.inputEl.value = "30000";
  await open.inputEl.change();
  assert.strictEqual(saved.openNoteLimit, 30000);
  let finishSave;
  p.saveSettings = () => new Promise((resolve) => { finishSave = resolve; });
  open.inputEl.value = "00042";
  const pendingSave = open.inputEl.change();
  assert.strictEqual(open.inputEl.value, "42");
  open.inputEl.value = "420";
  finishSave();
  await pendingSave;
  assert.strictEqual(open.inputEl.value, "420");
  p.saveSettings = async () => { saved = { ...p.settings }; };
  await commit(open, "1");
  T.setLang("ru");
  for (const [ui, [assistant, assistantName, contextNote, limits], descriptions, [lead, rest, example, range]] of [
    [container, ["The assistant", "What will I call it?", "Context note", "Limits"], [
      ["Open note limit", "The maximum number of characters the AI receives from the open note with each message."],
      ["Read-on-request limit", "The maximum number of characters the AI receives when you ask it to read a note."],
      ["Permanent context limit", "The maximum number of characters the AI receives with each message from a note with instructions or project details. You can choose the note in the “Context note” section."],
    ], [
      "⚠️ Text beyond the limit will be cut off.",
      "The note itself will remain unchanged.",
      "For example, if a note contains 32,000 characters and you set the limit to 30000, the AI will receive only the first 30,000 characters. The remaining 2,000 characters will be cut off when sent.",
      "Allowed values range from 1 to 1,000,000 characters. The model has a shared limit for notes, chat history and instructions.",
    ]],
    [render(), ["Ассистент", "Как его буду звать", "Заметка с контекстом", "Лимиты"], [
      ["Лимит открытой заметки", "Сколько символов максимум ИИ получает из открытой заметки с каждым сообщением."],
      ["Лимит чтения по запросу", "Сколько символов максимум ИИ получает, когда вы просите его прочитать заметку."],
      ["Лимит постоянного контекста", "Сколько символов максимум ИИ получает с каждым сообщением из заметки с инструкциями или сведениями о проекте. Выбрать заметку можно в разделе «Заметка с контекстом»."],
    ], [
      "⚠️ Текст сверх лимита будет обрезан.",
      "Сама заметка останется без изменений.",
      "Например, если в заметке 32 000 символов, а вы установили лимит 30000, ИИ получит только первые 30 000 символов. Оставшиеся 2 000 символов будут обрезаны при отправке.",
      "Допустимые значения — от 1 до 1 000 000 символов. У модели есть общий лимит на заметки, историю чата и инструкции.",
    ]],
  ]) {
    const warnings = ui.querySelectorAll(".oa-note-limits-warning");
    assert.strictEqual(warnings.length, 1);
    const [warning] = warnings;
    assert.strictEqual(warning.parentElement, ui);
    const rows = Array.from(ui.children);
    const [limitsHeading, warningRow, ...limitRows] = rows.slice(-5);
    assert.strictEqual(rows[0].textContent, assistant);
    assert(rows[0].matches(".setting-item-heading"));
    assert.strictEqual(rows[1].textContent, assistantName);
    assert(ui.fields[assistantName]);
    assert(rows.slice(2, -5).some((row) => row.matches(".setting-item-heading") && row.textContent === contextNote));
    assert(limitsHeading.matches(".setting-item-heading"));
    assert.strictEqual(limitsHeading.textContent, limits);
    assert.strictEqual(warningRow, warning);
    assert.deepStrictEqual(limitRows.map((row) => row.textContent), descriptions.map(([name]) => name));
    const paragraphs = warning.querySelectorAll("p");
    assert.deepStrictEqual(Array.from(paragraphs, (p) => p.textContent), [lead + " " + rest, example, range]);
    assert.strictEqual(paragraphs[0].querySelector("strong").textContent, lead);
    const [value] = paragraphs[1].textContent.match(/\b\d{5}\b/);
    for (const [name, description] of descriptions) {
      const field = ui.fields[name];
      assert.strictEqual(field.desc, description);
      await commit(field, value);
      assert.strictEqual(field.inputEl.value, value);
    }
  }
  assert.deepStrictEqual([p.settings.openNoteLimit, p.settings.readNoteLimit, p.settings.contextNoteLimit], [30000, 30000, 30000]);
  await commit(open, "1"); await commit(read, "1000000"); await commit(context, "123");
  T.setLang("en");
  p = await reload(saved);
  assert.deepStrictEqual([p.settings.openNoteLimit, p.settings.readNoteLimit, p.settings.contextNoteLimit], [1, 1000000, 123]);

  const app = H.fakeApp();
  const file = new H.TFile("allowed/note.md");
  let body = "Я🙂!";
  app.vault.getAbstractFileByPath = (path) => path === file.path ? file : null;
  app.vault.getMarkdownFiles = () => [file];
  app.vault.getRoot = () => ({ children: [] });
  let reads = 0;
  app.vault.cachedRead = async () => { reads++; return body; };
  const plugin = H.fakePlugin(app, { openNoteLimit: 2, readNoteLimit: 2, contextNoteLimit: 2, vaultMap: false, contextNote: file.path, fastModel: "" });
  plugin.lastNote = file;
  const agent = new T.Agent(plugin);
  const run = () => agent.runTool("read_note", { path: file.path }, { onEvent() {}, confirm: async () => false });
  let result = await run();
  assert(result.includes("Я🙂") && !result.includes("Я🙂!") && result.includes("Do NOT call rewrite_note"));
  body = "Я🙂";
  assert(!(await run()).includes("Do NOT call rewrite_note"));
  body = "# A…";
  plugin.settings.openNoteLimit = 4;
  assert((await agent.openerFor("hello", "")).includes(body));
  assert(!(await agent.openerFor("hello", "")).includes("only the beginning"));
  for (const channel of ["telegram", "connector"]) assert.strictEqual(await agent.openerFor("hello", channel), "hello");
  body = "**ABC**";
  let prompt = await T.buildSystemPrompt(plugin);
  assert(prompt.includes("AB\n[Context note truncated.]") && !prompt.includes("**ABC**"));
  plugin.settings.privateFolders = "allowed";
  assert.strictEqual(await agent.openerFor("hello", ""), "hello");
  let readsBefore = reads;
  await run();
  assert.strictEqual(reads, readsBefore);
  assert(!(await T.buildSystemPrompt(plugin)).includes("AB\n[Context note truncated.]"));
  plugin.settings.privateFolders = ""; plugin.settings.scopeMode = "exclude"; plugin.settings.scopeFolders = "allowed";
  assert.strictEqual(await agent.openerFor("hello", ""), "hello");
  readsBefore = reads;
  await run();
  assert.strictEqual(reads, readsBefore);
  assert(!(await T.buildSystemPrompt(plugin)).includes("AB\n[Context note truncated.]"));
  plugin.settings.scopeMode = "all"; plugin.settings.canRead = false;
  assert.strictEqual(await agent.openerFor("hello", ""), "hello");
  readsBefore = reads;
  await run();
  assert.strictEqual(reads, readsBefore);
  const disabled = await new T.VaultMcpServer(plugin).call({ agent }, "read_note", { path: file.path });
  assert(disabled.isError);
  plugin.settings.canRead = true;
  body = "x".repeat(29990) + "\nLAST LINE";
  plugin.settings.readNoteLimit = 30000;
  plugin.settings.openNoteLimit = 30000;
  assert((await agent.openerFor("hello", "")).includes(body));
  result = await run();
  assert(result.endsWith(body));
  const server = new T.VaultMcpServer(plugin);
  plugin.settings._skillIndex = [];
  let mcp = await server.call({ agent }, "read_note", { path: file.path });
  assert(mcp.content[0].text.endsWith(body));
  let requests = [];
  agent.ensureSkills = async () => {};
  agent.ask = async (messages, options) => {
    requests.push({ messages: messages.map((m) => ({ ...m })), options });
    return requests.length === 1
      ? { tool_calls: [{ id: "1", function: { name: "read_note", arguments: JSON.stringify({ path: file.path }) } }] }
      : { content: "Done." };
  };
  agent.finishAnswer = async () => "Done.";
  await agent.runInner([], "hello", { onEvent() {}, confirm: async () => false });
  assert(requests[1].messages.find((m) => m.role === "tool").content.endsWith(body));
  assert.strictEqual(requests[0].options.maxTokens, plugin.settings.replyTokens);
  plugin.settings.readNoteLimit = 8000;
  requests = [];
  await agent.runInner([], "hello", { onEvent() {}, confirm: async () => false });
  assert(requests[1].messages.find((m) => m.role === "tool").content.includes("Do NOT call rewrite_note"));
  mcp = await server.call({ agent }, "read_note", { path: file.path });
  assert(mcp.content[0].text.includes("Do NOT call rewrite_note"));
  const defaultResult = await run();
  assert(defaultResult.includes("x".repeat(8000)) && !defaultResult.includes("x".repeat(8001)));
  const other = await server.call({ agent: { runTool: async () => "z".repeat(9000) } }, "search_notes", { query: "z" });
  assert.strictEqual(other.content[0].text.length, 8000);
  const long = await server.call({ agent: { runTool: async () => "z".repeat(70000) } }, "read_article", { url: "https://example.com" });
  assert.strictEqual(long.content[0].text.length, 64000);
  await checkPanelRequests(T);
  await checkWarningUi(T);
  await checkStaleWarnings(T);
  await checkRestoredDraftAfterStaleWarning(T);
  await checkCloseDuringConversationLoad(T);
  await checkWarningDuringUnrelatedChanges(T);
  await checkSendingDuringWarning(T);
};

if (require.main === module) module.exports().then(() => console.log("note limits: OK"), (e) => { console.error(e); process.exitCode = 1; });
