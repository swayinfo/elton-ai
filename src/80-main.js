/* ============================================================
 *  Plugin
 * ========================================================== */
class EltonAI extends ObsidianPlugin {
  /** Раз в неделю — сколько заметок ждёт индексации. Ничего не делает сама. */
  async remindIndex() {
    const s = this.settings;
    if (!s.indexRemind || !s.semanticSearch) return;

    const WEEK = 7 * 24 * 60 * 60 * 1000;
    if (Date.now() - (s.indexRemindAt || 0) < WEEK) return;

    let pending = 0;
    try { pending = await this.vault.pendingCount(); } catch { return; }
    // Две-три заметки погоды не делают, а сообщение из-за них — назойливость.
    if (pending < 15) return;

    s.indexRemindAt = Date.now();
    await this.saveSettings();
    // The line itself is the way in: a path through settings to read and
    // then walk was the reason nobody followed it.
    const n = new Notice(t("{0} notes are not in the search index yet — click to update.", pending), 12000);
    try { n.noticeEl.onclick = () => this.openIndex(); } catch { /* an older Notice */ }
  }

  async onload() {
    await this.loadSettings();
    setLang(this.settings.lang === "auto" ? null : this.settings.lang);

    // Seeded only after the language is known, so the starter scenarios are
    // named in the reader's language. An empty array is a deliberate state —
    // someone who deleted all of them does not want them back.
    if (this.settings.scenarios == null) {
      this.settings.scenarios = defaultScenarios();
      await this.saveSettings();
    }

    this.ai = new AIClient(this);
    this.spend = new SpendTracker(this);
    this.billing = new Billing(this);
    this.ambience = new Ambience(this);
    /* Before everything that writes or talks: the vault records each change
       into the journal, and every channel reads the conversation from memory. */
    this.memory = new ConversationMemory(this);
    this.journal = new ChangeJournal(this);
    this.memory.load().catch(() => {});
    this.journal.load().catch(() => {});
    this.vault = new VaultBridge(this);
    this.index = new IndexRunner(this);
    this.updates = new UpdateChecker(this);
    this.conversations = new ConversationStore(this);
    this.mcp = new VaultMcpServer(this);
    try {
      this.index.bar = this.addStatusBarItem();
      this.index.bar.addClass("oa-index-bar");
      this.index.bar.onclick = () => this.openIndex();
      this.index.paint();
    } catch { /* no status bar on this platform */ }
    this.recorder = new Recorder();
    this.speaker = new Speaker(this);
    this.scheduler = new AutomationScheduler(this);
    this.telegram = new TelegramBridge(this);
    this.connector = new ConnectorBridge(this);
    this.lastNote = null;

    this.registerView(VIEW_TYPE, (leaf) => new AssistantView(leaf, this));

    if (obsidian.addIcon) obsidian.addIcon(MARK_ID, MARK_SVG);
    this.ribbon = this.addRibbonIcon(MARK_ID, t("Elton AI"), () => this.openPanel());
    this.registerCommands();

    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor) => {
      const sel = editor && editor.getSelection ? editor.getSelection().trim() : "";
      if (!sel) return;
      menu.addItem((item) => item
        .setTitle(t("Ask the assistant"))
        .setIcon(MARK_ID)
        .onClick(() => this.askAboutSelection(sel)));
    }));

    // Держим ссылку: окно «что нового» открывает настройки сразу
    // на вкладке коннектора, а вкладка живёт в самой странице.
    this.settingTab = new AssistantSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.registerHoldKey();

    /*
     * Индекс стареет молча: поиск не ломается, он просто перестаёт видеть
     * написанное на прошлой неделе. Раз в неделю говорим об этом вслух.
     *
     * Через минуту после запуска, а не сразу: человек открыл хранилище,
     * чтобы работать, а не читать сообщения. Дальше — раз в сутки, этого
     * с запасом хватает для недельного напоминания.
     */
    this.registerInterval(window.setInterval(() => this.remindIndex(), 24 * 60 * 60 * 1000));
    window.setTimeout(() => this.remindIndex(), 60 * 1000);

    // Which note is on screen decides what "this" and "here" mean. The
    // workspace's own idea of the active file goes stale the moment focus
    // moves to the assistant panel, so track markdown opens explicitly.
    this.registerEvent(this.app.workspace.on("file-open", (f) => {
      if (f instanceof TFile && f.extension === "md") this.lastNote = f;
    }));

    this.app.workspace.onLayoutReady(async () => {
      // «Where it may work» is gone; its folders move to «Private» once.
      this.migrateScope().catch((e) => console.warn("[Elton AI] scope:", e && e.message));
      // The vault server for outside agents, when it was left on.
      if (this.mcp) this.mcp.sync().catch((e) => console.warn("[Elton AI] MCP server:", e && e.message));
      const f = this.app.workspace.getActiveFile();
      if (f && f.extension === "md") this.lastNote = f;
      // Build the word index in the background so the first question doesn't
      // pay for it.
      this.vault.buildIndex().catch(() => {});

      // Start the automation timer once the vault is ready to be read.
      this.scheduler.start();
      // The bot answers from the vault, so it must not start before the vault
      // is there to answer from.
      this.telegram.start();
      this.connector.start();

      /* After the layout, not before: while the vault loads, Obsidian fires
         "create" for every file in it, and each would have been queued. */
      this.registerEvent(this.app.vault.on("modify", (f) => this.index.touch(f.path)));
      this.registerEvent(this.app.vault.on("create", (f) => this.index.touch(f.path)));
      this.registerEvent(this.app.vault.on("rename", (f, old) => {
        if (this.index.auto) this.vault.renameEmbedding(old, f.path).catch(() => {});
        // A conversation note moved by hand is still the one being written.
        if (old === this.settings.convPath) { this.settings.convPath = f.path; this.saveSettings(); }
      }));
      this.registerEvent(this.app.vault.on("delete", (f) => {
        if (this.index.auto) this.vault.dropEmbedding(f.path).catch(() => {});
      }));
      const later = window.setTimeout(() => this.index.catchUp().catch(() => {}), 90000);
      this.register(() => window.clearTimeout(later));

      /* Updates: half a minute after start, so the vault is open and calm,
         then every twelve hours for vaults that stay open for days. */
      const upd = window.setTimeout(() => this.updates.startup().catch(() => {}), 30000);
      this.register(() => window.clearTimeout(upd));
      this.registerInterval(window.setInterval(() => this.updates.startup().catch(() => {}), UPDATE_EVERY));

      if (!this.settings.onboarded) {
        // Persist the flag before opening: a sync writing data.json can
        // re-trigger onload, and greeting someone twice is worse than not
        // greeting them at all.
        this.settings.onboarded = true;
        // Новичку рассказывать, что изменилось, нечего: он ничего
        // предыдущего не видел, и онбординг покажет то же самое подробнее.
        this.settings.seenVersion = this.manifest.version;
        await this.saveSettings();
        new OnboardingModal(this.app, this).open();
      } else {
        if (this.settings.openOnStartup) this.activateView();
        if (this.settings.seenVersion !== this.manifest.version) {
          // Флаг раньше окна по той же причине, что и выше.
          const prev = this.settings.seenVersion;
          this.settings.seenVersion = this.manifest.version;
          await this.saveSettings();
          new WhatsNewModal(this.app, this, this.manifest.version, prev).open();
        }
      }
    });

    // Keep the index roughly honest without rebuilding on every keystroke.
    const stale = obsidian.debounce(() => { this.vault.index = null; this.vault._map = null; }, 20000, true);
    for (const ev of ["create", "delete", "rename", "modify"]) {
      this.registerEvent(this.app.vault.on(ev, stale));
    }
  }

  /**
   * The palette entries.
   *
   * Their own method because they carry translated names, and those are fixed
   * at the moment they are registered — which is load time. Changing the
   * language then left five commands and a ribbon tooltip speaking the old
   * one until Obsidian was restarted, and "restart for the rest of it" is a
   * poor answer to a setting that otherwise takes effect instantly. Calling
   * this again re-registers them under the same ids, which replaces them.
   */
  registerCommands() {
    // Not named after the plugin: the palette already prefixes every entry
    // with it, and "Elton AI: Elton AI" tells you nothing.
    // Ids stay: hotkeys people already set keep working.
    this.addCommand({ id: "open", name: t("Open the chat and type"), callback: () => this.openPanel() });
    this.addCommand({
      id: "talk",
      name: t("Talk by voice"),
      callback: async () => { const v = await this.activateView(); if (v) v.toggleTalk(); },
    });
    this.addCommand({
      id: "onboarding",
      name: t("Open the setup guide"),
      callback: () => new OnboardingModal(this.app, this).open(),
    });
    this.addCommand({
      id: "conversations",
      name: t("Conversations: switch to another"),
      callback: async () => {
        const v = await this.activateView();
        if (!v) return;
        if (this.settings.viewMode !== "chat") { this.settings.viewMode = "chat"; await this.saveSettings(); v.render(); }
        if (!v.histEl) v.openHistory();
      },
    });
    this.addCommand({
      id: "new-conversation",
      name: t("New conversation"),
      callback: async () => { const v = await this.openPanel(); if (v) { await v.newConversation(); v.focusInput(); } },
    });
    this.addCommand({
      id: "index",
      name: t("Index: search by meaning"),
      callback: () => this.openIndex(),
    });
    this.addCommand({
      id: "guide",
      name: t("Open the guide"),
      callback: () => new GuideModal(this.app, this).open(),
    });
    this.addCommand({
      id: "check-update",
      name: t("Check for updates"),
      callback: async () => {
        const m = await this.updates.check({ force: true });
        if (!m) { new Notice(t("Elton AI {0} is the latest version.", this.manifest.version)); return; }
        const n = new Notice(t("Elton AI {0} is out (you have {1}). Click to open the update.", m.version, this.manifest.version), 15000);
        try { n.noticeEl.onclick = () => this.updates.install(); } catch { /* an older Notice */ }
      },
    });
    this.addCommand({
      id: "feedback",
      name: t("Report a problem or suggest an idea"),
      callback: () => openFeedback(),
    });
    this.addCommand({
      id: "whats-new",
      name: t("What’s new"),
      callback: () => new WhatsNewModal(this.app, this, this.manifest.version).open(),
    });
    this.addCommand({
      id: "scenario",
      name: t("Run a scenario"),
      callback: () => new ScenarioPickerModal(this.app, this).open(),
    });

    // Highlight a paragraph and ask about it. Every assistant plugin worth
    // using has this and it is how most people first reach for one: the
    // question starts from something already in front of them, not from a
    // blank panel they have to describe their way back to.
    this.addCommand({
      id: "ask-selection",
      name: t("Ask about the selected text"),
      editorCheckCallback: (checking, editor) => {
        const has = !!(editor && editor.getSelection && editor.getSelection().trim());
        if (!checking && has) this.askAboutSelection(editor.getSelection());
        return has;
      },
    });
  }

  /** Everything that has to be redrawn or re-registered when the language changes. */
  applyLanguage() {
    this.registerCommands();
    if (this.ribbon) this.ribbon.setAttr("aria-label", t("Elton AI"));
    this.refreshViews();
    // The bot's menu is built from scenario names, which are the user's own
    // words — but /help around them is not.
    if (this.telegram) this.telegram.syncCommands();
  }

  /**
   * Hold a key anywhere in Obsidian and talk.
   *
   * Not an Obsidian command: commands fire once on the way down and say
   * nothing about the way up, so "hold to speak" cannot be built on one. The
   * listener is on the window in capture phase — otherwise an editor with
   * focus swallows the combination before it is ever seen — and it opens the
   * panel if it is closed, which is the whole point of it being global.
   */
  registerHoldKey() {
    let down = false;
    this.registerDomEvent(window, "keydown", (e) => {
      const hk = this.settings.holdKey;
      if (!hotkeyMatches(hk, e)) return;
      e.preventDefault();
      e.stopPropagation();
      // Held keys repeat. The second one must not start a second recording.
      if (down || e.repeat) return;
      down = true;
      this.activateView().then((v) => { if (v) v.startHold(); else down = false; });
    }, true);

    // Any keyup that ends the combination ends the recording — letting go of
    // Ctrl while still on Space has to stop it too, or the microphone stays
    // open on a combination that is no longer held.
    this.registerDomEvent(window, "keyup", (e) => {
      const hk = this.settings.holdKey;
      if (!down || !hk) return;
      const releases = e.code === hk.code
        || (hk.ctrl && /^Control/.test(e.code)) || (hk.shift && /^Shift/.test(e.code))
        || (hk.alt && /^Alt/.test(e.code)) || (hk.meta && /^Meta/.test(e.code));
      if (!releases) return;
      down = false;
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        if (leaf.view && leaf.view.stopHold) leaf.view.stopHold();
      }
    }, true);

    // A window that loses focus never delivers the keyup, and the microphone
    // would sit open until the tab came back.
    this.registerDomEvent(window, "blur", () => {
      if (!down) return;
      down = false;
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        if (leaf.view && leaf.view.stopHold) leaf.view.stopHold();
      }
    });
  }

  onunload() {
    if (this.mcp) this.mcp.stop();
    if (this.index) this.index.dispose();
    this.speaker.stop();
    this.recorder.stop();
    this.ambience.stop();
    this.telegram.stop();
    if (this.connector) this.connector.stop();
    // Whatever is still waiting on a timer goes to disk now.
    if (this.memory) this.memory.saveNow();
    if (this.journal) this.journal.saveNow();
  }

  async loadSettings() {
    const raw = (await this.loadData()) || {};
    // Nested objects need a deeper merge than Object.assign, or a saved
    // file from an older version loses the keys added since.
    this.settings = Object.assign({}, DEFAULT_SETTINGS, raw, {
      keys: Object.assign({}, DEFAULT_SETTINGS.keys, raw.keys),
      bases: Object.assign({}, DEFAULT_SETTINGS.bases, raw.bases),
      models: Object.assign({}, DEFAULT_SETTINGS.models, raw.models),
      cloudFallback: Object.assign({}, DEFAULT_SETTINGS.cloudFallback, raw.cloudFallback),
      telegram: Object.assign({}, DEFAULT_SETTINGS.telegram, raw.telegram),
      engineModel: Object.assign({}, DEFAULT_SETTINGS.engineModel, raw.engineModel),
      enginePath: Object.assign({}, DEFAULT_SETTINGS.enginePath, raw.enginePath),
      mcp: Object.assign({}, DEFAULT_SETTINGS.mcp, raw.mcp),
    });

    /* The old default was the English word "Assistant", saved into every
       data.json on first save — so a Russian vault greeted its owner with
       "Меня зовут Assistant" and headed the panel in English. Nobody chose
       it; it is the product's own name now, which needs no translating. */
    if (!this.settings.assistantName || this.settings.assistantName === "Assistant") {
      this.settings.assistantName = "Elton AI";
    }

    /* Piper is gone in 5.0: it needed a server of its own running beside
       Obsidian, and the free system voice and the Elton AI voice cover both
       ends of what it was for. */
    if (this.settings.ttsEngine === "piper") this.settings.ttsEngine = "system";
    if (this.settings.ttsBeforeEngine === "piper") this.settings.ttsBeforeEngine = "system";

    /* Models OpenRouter has retired fail every request with a 404, and the
       4.x default is a step behind. Healed here, said once, out loud. */
    const moved = migrateModels(this.settings);
    // 5.0.3: the index has a service and a model of its own.
    const embedMoved = !this.settings.embedModels && migrateEmbed(this.settings, await this.hasIndexOnDisk());
    if (raw.modelsUpdated !== "5.0" || embedMoved) await this.saveData(this.settings);
    if (moved.length) {
      const list = moved.map(([a, b]) => `${a} → ${b}`).join("\n");
      window.setTimeout(() => new Notice(t("Models updated:\n{0}", list), 12000), 4000);
    }

    // A voice saved for one engine is rejected by another, and the only
    // symptom is the robotic system voice. Heal it here rather than waiting
    // for the user to find the dropdown.
    const cfg = ttsProfileFor(this.settings.provider === "local"
      ? this.settings.cloudFallback.provider : this.settings.provider);
    const fixed = pickVoice(cfg, this.settings.cloudVoice);
    if (fixed !== this.settings.cloudVoice) {
      console.warn(`[Elton AI] voice "${this.settings.cloudVoice}" is not available here — using "${fixed}"`);
      this.settings.cloudVoice = fixed;
      await this.saveData(this.settings);
    }
  }

  /**
   * Is there an index with vectors in it? Asked once, by the 5.0.3 migration.
   *
   * The file being there is not enough: notes too short for a vector are noted
   * down in it even when every request was refused. So a small file is read,
   * and only one of several megabytes is taken at its word.
   */
  async hasIndexOnDisk() {
    if (this.settings.embedIndexPath) return true;
    const a = this.app.vault.adapter;
    for (const end of ["", ".log", ".part"]) {
      try {
        const p = normalizePath(this.manifest.dir + "/embeddings.json" + end);
        if (!(await a.exists(p))) continue;
        const st = await a.stat(p);
        if (st && st.size > 4000000) return true;
        if (/"(?:b|v|embedding)":\s*["[]/.test(await a.read(p))) return true;
      } catch { /* unreadable: the index itself will say so */ }
    }
    return false;
  }

  /**
   * «Where it may work» (whole vault / only these / all but these) was a
   * second folder list beside «Private», and the two were easy to confuse.
   * 5.0 keeps one: what was outside the working area becomes private — the
   * same effect, in the place people look. Once, then the old fields clear.
   */
  async migrateScope() {
    const s = this.settings;
    if (!s.scopeMode || s.scopeMode === "all") return;
    const list = this.vault.scopeList();
    const priv = new Set(this.vault.privateList());
    if (s.scopeMode === "exclude") {
      list.forEach((f) => priv.add(f));
    } else if (list.length) {
      // Everything not on the way to a kept folder, level by level.
      const keep = (p) => list.some((f) => f === p || f.startsWith(p + "/") || p.startsWith(f + "/"));
      const walk = (folder) => {
        for (const ch of folder.children || []) {
          if (!(ch instanceof TFolder)) continue;
          if (!keep(ch.path)) priv.add(ch.path);
          else if (!list.includes(ch.path)) walk(ch);
        }
      };
      walk(this.app.vault.getRoot());
    }
    const before = this.vault.privateList().length;
    s.privateFolders = [...priv].join("\n");
    s.scopeMode = "all";
    s.scopeFolders = "";
    this.vault.index = null;
    this.vault._map = null;
    await this.saveSettings();
    const added = priv.size - before;
    if (added > 0) new Notice(t("«Where it may work» is now part of «Private folders»: {0} folders moved there, so nothing the assistant could not see before is visible now.", added), 12000);
  }

  /** Can a question be answered at all — by a model from the AI tab or by a program on this computer? */
  canAnswer() {
    return this.ai.isConfigured() || !!engineOf(this.settings);
  }

  async saveSettings() {
    await this.saveData(this.settings);
    // The bot's "/" menu is built from the scenarios, so it goes stale the
    // moment one is renamed. Debounced: this runs on every keystroke in a
    // settings field, and the menu is one HTTP call.
    if (!this._syncCmds) {
      this._syncCmds = obsidian.debounce(() => { this.telegram.syncCommands(); }, 4000);
    }
    this._syncCmds();

    /* Список промптов приложение узнаёт один раз, когда подключается. Значит
       после правки сценария в телефоне остаётся вчерашний список — до
       перезапуска Obsidian. Сверяем отпечаток и, если он изменился, просим
       коннектор рассказать о себе заново: он сделает это на ближайшем круге,
       в пределах полуминуты. Отпечаток нужен потому, что сюда приходят на
       каждое нажатие клавиши в настройках. */
    const stamp = JSON.stringify((this.settings.scenarios || [])
      .filter((x) => x && x.enabled && x.prompt)
      .map((x) => [x.emoji, x.name, x.prompt]));
    if (stamp !== this._promptStamp) {
      this._promptStamp = stamp;
      if (this.connector) this.connector.refreshAbout();
    }
  }

  /** Open the panel where the user asked for it, reusing an existing one. */
  /** Opened by the person (ribbon, command, settings): ready to type at once. */
  async openPanel() {
    const v = await this.activateView();
    if (v && v.focusInput) v.focusInput();
    return v;
  }

  async activateView() {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE);
    if (existing.length) {
      workspace.revealLeaf(existing[0]);
      return existing[0].view;
    }
    const where = this.settings.viewLocation;
    const leaf = where === "main" ? workspace.getLeaf("tab")
      : where === "left" ? workspace.getLeftLeaf(false)
      : workspace.getRightLeaf(false);
    if (!leaf) return null;
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    workspace.revealLeaf(leaf);
    return leaf.view;
  }

  /**
   * The prompt behind "ask about this".
   *
   * Kept out of the view so it can be read and tested on its own: the wording
   * is what decides whether the answer is about the highlighted sentence or
   * about the note it happens to sit in.
   */
  static selectionPrompt(selection) {
    const text = String(selection || "").trim();
    if (!text) return "";
    return t("The user highlighted this passage in the note they are reading:\n\n«{0}»\n\nAnswer about this passage specifically, not about the note as a whole. Explain what it means and why it matters, and say plainly if it is unclear or unfinished. Search their other notes if that helps place it.", text);
  }

  /** Send a highlighted passage to the panel and answer about it. */
  async askAboutSelection(selection) {
    const prompt = EltonAI.selectionPrompt(selection);
    if (!prompt) { new Notice(t("Select some text first")); return; }
    const view = await this.activateView();
    if (view) view.askAbout(selection, prompt);
  }

  refreshViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view && leaf.view.render) leaf.view.render();
    }
  }

  openSettings() {
    this.app.setting.open();
    this.app.setting.openTabById(this.manifest.id);
  }

  /** The index window — from the panel, the palette, the status bar, the reminder. */
  openIndex() {
    new IndexModal(this.app, this).open();
  }

  /**
   * Write the panel's conversation out as a note — the whole of it, every
   * time, into the note it belongs to (see 56-history.js).
   */
  async saveConversation(messages) {
    if (!messages.length) return;
    const s = this.settings;
    try {
      let file = s.convPath ? this.app.vault.getAbstractFileByPath(s.convPath) : null;
      let announce = false;
      if (!(file instanceof TFile)) {
        // First answer of a new conversation — or its note was deleted, in
        // which case the conversation simply gets a new one.
        const folder = convFolder(this);
        await this.vault.ensureFolder(folder);
        // Local time: the old name was in UTC, three hours off in Moscow.
        const d = new Date();
        const p2 = (n) => String(n).padStart(2, "0");
        const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}-${p2(d.getMinutes())}`;
        const name = String(s.assistantName || "Elton AI").replace(/[\\/:*?"<>|#^[\]]/g, "").trim() || "Elton AI";
        let path = normalizePath(`${folder}/${name} ${stamp}.md`);
        for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) path = normalizePath(`${folder}/${name} ${stamp} (${i}).md`);
        s.convPath = path;
        s.convCreated = new Date().toISOString();
        await this.saveSettings();
        file = null;
        // Saving that nobody can find is the same as not saving.
        announce = true;
      }
      const meta = Object.assign(convSpeakers(this), { created: s.convCreated || new Date().toISOString() });
      const body = conversationToNote(messages, meta);
      if (file) await this.app.vault.modify(file, body);
      else await this.app.vault.create(s.convPath, body);
      if (announce) new Notice(t("Conversation is being saved: {0}", s.convPath), 8000);
    } catch (e) { console.warn("[Elton AI] could not save the conversation:", e.message); }
  }

  /** «+»: the next answer starts a note of its own. */
  async forgetConversationNote() {
    if (!this.settings.convPath) return;
    this.settings.convPath = "";
    this.settings.convCreated = "";
    await this.saveSettings();
  }
}

module.exports = EltonAI;

/* nosourcemap */