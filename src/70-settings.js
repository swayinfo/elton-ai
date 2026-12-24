/* ============================================================
 *  A group of settings, in a window
 *
 *  The tab lists what there is and what state it is in; the window
 *  holds the controls. Used wherever a single tab had grown into a
 *  page you scroll rather than read.
 *
 *  `build` is called again on every redraw, because half of these
 *  settings decide whether the others exist — turning the map off
 *  removes the map, choosing a scope adds a folder list.
 * ========================================================== */
class SettingsGroupModal extends Modal {
  constructor(app, title, build, onClose) {
    super(app);
    this.title = title;
    this.build = build;
    this.done = onClose;
  }

  onOpen() {
    this.modalEl.addClass("oa-scen-edit");
    this.draw();
  }

  draw() {
    const c = this.contentEl;
    const was = this.bodyEl ? this.bodyEl.scrollTop : 0;

    c.empty();
    c.createEl("h3", { text: this.title });
    this.bodyEl = c.createDiv({ cls: "oa-group-body" });
    this.build(this.bodyEl);
    const row = c.createDiv({ cls: "oa-modal-buttons" });
    // One button, and it says done rather than save: everything in here is
    // written the moment it is touched, exactly as on a settings page.
    row.createEl("button", { cls: "mod-cta", text: t("Done") }).onclick = () => this.close();

    // Not `keepScroll`: the scrolling box itself is rebuilt here, so the
    // position has to be carried across to the new one by hand.
    if (was) {
      this.bodyEl.scrollTop = was;
      window.requestAnimationFrame(() => { if (this.bodyEl) this.bodyEl.scrollTop = was; });
    }
  }

  onClose() {
    this.contentEl.empty();
    if (this.done) this.done();
  }
}

/* ============================================================
 *  Settings
 *
 *  Split across tabs rather than one long scroll: each tab is a
 *  whole job ("I'm connecting an AI", "I'm deciding what it may
 *  touch"), so you only face the handful of options that belong to
 *  what you came to do.
 * ========================================================== */
/** The parts of the «Connections» tab. Their ids are the old tab names, so old links still work. */
const CONNECTION_PARTS = [
  { id: "connector", icon: "smartphone", label: () => t("Phone") },
  { id: "telegram", icon: "send", label: () => "Telegram" },
  { id: "mcp", icon: "plug-zap", label: () => "MCP" },
  { id: "apify", icon: "link", label: () => "Apify" },
];

class AssistantSettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; this._tab = "home"; }

  get s() { return this.plugin.settings; }

  display() {
    const c = this.containerEl;

    /* Hold the reader's place across a redraw. `display()` is called by a
       couple of dozen controls, and each one used to throw the scroll position
       away. The scrolling element is Obsidian's own tab container. */
    const scroller = c.closest(".vertical-tab-content") || c.parentElement;
    const back = keepScroll(scroller);

    c.empty();
    c.addClass("oa-settings");

    /* Seven tabs, each a job you arrive with. The first is the one people
       land on: the state of everything, and the way in for anyone who does
       not want to read a settings page at all. Interface is gone as a tab —
       what it held went where it belongs. */
    const TABS = [
      { id: "home", label: t("Home") },
      { id: "guide", label: t("Guide") },
      { id: "ai", label: t("AI") },
      { id: "voice", label: t("Voice") },
      { id: "access", label: t("Access") },
      { id: "index", label: t("Index") },
      { id: "scenarios", label: t("Scenarios") },
      // Phone, Telegram and MCP were three tabs for one idea — other ways
      // to reach the assistant. One tab, three parts: eight tabs, not ten.
      { id: "connections", label: t("Connections") },
    ];
    // Old names still open the right tab — the What's-new window and older
    // links ask for "connection" or "persona".
    const alias = { connection: "ai", persona: "ai", ui: "home", tasks: "scenarios" };
    if (alias[this._tab]) this._tab = alias[this._tab];
    // The old tab names still lead to their part of «Connections».
    if (CONNECTION_PARTS.some((x) => x.id === this._tab)) { this._part = this._tab; this._tab = "connections"; }
    if (!TABS.some((x) => x.id === this._tab)) this._tab = "home";
    const bar = c.createDiv({ cls: "oa-set-tabs" });
    let active = null;
    TABS.forEach((tab) => {
      const on = tab.id === this._tab;
      const el = bar.createDiv({ cls: "oa-set-tab" + (on ? " is-on" : ""), text: tab.label });
      if (on) active = el;
      el.onclick = () => { this._tab = tab.id; this.display(); };
    });
    if (active) active.scrollIntoView({ block: "nearest", inline: "nearest" });

    const body = c.createDiv({ cls: "oa-set-body" });
    ({
      home: () => this.tabHome(body),
      guide: () => guideScreen(body, this.plugin, () => this.display()),
      index: () => indexScreen(body, this.plugin, () => this.display()),
      connections: () => this.tabConnections(body),
      ai: () => this.tabAI(body),
      voice: () => this.tabVoice(body),
      access: () => this.tabAccess(body),
      scenarios: () => this.tabTasks(body),
    })[this._tab]();

    if (this._tab === this._drawnTab) back();
    this._drawnTab = this._tab;
  }

  go(tab) { this._tab = tab; this.display(); }

  /**
   * Phone, Telegram, MCP: a segmented switch on top, one part below. Each
   * segment carries a dot that says whether that road is open, so the state
   * is visible without opening anything.
   */
  tabConnections(c) {
    const s = this.s;
    if (!CONNECTION_PARTS.some((x) => x.id === this._part)) this._part = "connector";
    const on = {
      connector: !!(s.connector && s.connector.enabled),
      telegram: !!(s.telegram && s.telegram.enabled),
      mcp: !!(engineOf(s) || (s.mcp && s.mcp.serve)),
      apify: !!String(s.apifyKey || "").trim(),
    };
    const seg = c.createDiv({ cls: "oa-seg", attr: { role: "tablist" } });
    for (const part of CONNECTION_PARTS) {
      const b = seg.createEl("button", { cls: "oa-seg-btn" + (part.id === this._part ? " is-on" : ""), attr: { role: "tab", "aria-selected": part.id === this._part ? "true" : "false" } });
      setIcon(b.createSpan({ cls: "oa-seg-icon" }), part.icon);
      b.createSpan({ text: part.label() });
      if (on[part.id]) b.createSpan({ cls: "oa-seg-dot", attr: { "aria-label": t("On") } });
      b.onclick = () => { if (this._part !== part.id) { this._part = part.id; this.display(); } };
    }
    const body = c.createDiv({ cls: "oa-seg-body" });
    if (this._part === "telegram") this.tabTelegram(body);
    else if (this._part === "mcp") mcpScreen(body, this.plugin, () => this.display());
    else if (this._part === "apify") this.tabApify(body);
    else this.tabConnector(body);
  }

  /* ── home ───────────────────────────────────────────────── */
  tabHome(c) {
    const s = this.s;
    const hero = c.createDiv({ cls: "oa-home" });
    const h = new Date().getHours();
    const hi = h < 5 ? t("Good night") : h < 12 ? t("Good morning") : h < 18 ? t("Good afternoon") : t("Good evening");
    hero.createDiv({ cls: "oa-home-hi", text: s.userName ? `${hi}, ${s.userName}` : hi });
    hero.createDiv({ cls: "oa-home-sub", text: t("{0} lives in this vault. Here is how it is set up.", s.assistantName || "Elton AI") });
    const acts = hero.createDiv({ cls: "oa-home-acts" });
    const open = acts.createEl("button", { cls: "mod-cta", text: t("Open the assistant") });
    open.onclick = () => { try { this.app.setting.close(); } catch { /* already closed */ } this.plugin.openPanel(); };
    const guide = acts.createEl("button", { text: t("Guide") });
    guide.onclick = () => this.go("guide");
    const tour = acts.createEl("button", { text: t("Welcome tour") });
    tour.onclick = () => new OnboardingModal(this.app, this.plugin).open();

    // A newer release, when there is one: the first thing on the page.
    updateCard(c, this.plugin);

    /* The state of everything, one line each, with the button that fixes it.
       Someone opening settings usually came to check one of these four. */
    const list = c.createDiv({ cls: "oa-status" });
    const row = (icon, name, state, ok, btn, goTo) => {
      const r = list.createDiv({ cls: "oa-st" + (ok === false ? " is-warn" : ok ? " is-ok" : "") });
      setIcon(r.createDiv({ cls: "oa-st-icon" }), icon);
      const b = r.createDiv({ cls: "oa-st-body" });
      b.createDiv({ cls: "oa-st-name", text: name });
      const st = b.createDiv({ cls: "oa-st-state", text: state });
      const go = r.createEl("button", { text: btn });
      go.onclick = () => this.go(goTo);
      return st;
    };

    const p = PROVIDERS[s.provider];
    const hasKey = !p.needsKey || !!(s.keys[s.provider] || "").trim();
    const aiState = row("sparkles", t("AI"),
      hasKey ? `${t(p.label)} · ${s.models[s.provider] || p.model}` : t("No key yet — answers cannot start"),
      hasKey, hasKey ? t("Change") : t("Connect"), "ai");
    if (hasKey && s.provider === "obsimind" && this.plugin.spend) {
      this.plugin.spend.readBalance().then((b) => {
        if (b == null) return;
        const un = this.plugin.spend.account && this.plugin.spend.account.unlim;
        aiState.setText(`${t(p.label)} · ${s.models[s.provider] || p.model} · ` +
          (un ? t("Unlimited until {0}", billingDay(un.until)) : `${Math.round(b)} ₽`));
      }).catch(() => {});
    }

    const preset = accessPreset(s);
    const accessName = { read: t("Read only"), write: t("Read and write"), full: t("Full access"), custom: t("Your own combination") }[preset];
    const priv = this.plugin.vault.privateList().length;
    row("shield-check", t("Access"), accessName + (priv ? " · " + t("{0} private folders", priv) : ""), true, t("Change"), "access");

    const cfg = this.plugin.connector.cfg;
    const phone = isMobile()
      ? row("smartphone", t("Phone app"), t("Set up on the computer — it is the one that answers"), null, t("Open"), "connector")
      : row("smartphone", t("Phone app"), cfg.enabled ? t("On · checking devices…") : t("Off"), cfg.enabled ? true : null,
        cfg.enabled ? t("Open") : t("Turn on"), "connector");
    if (cfg.enabled && !isMobile()) {
      this.plugin.connector.listDevices().then((d) => {
        const n = d.filter((x) => x && x.name !== QUICK_NAME).length;
        phone.setText(n ? t("On · {0} devices connected", n) : t("On · no phone connected yet"));
      }).catch(() => phone.setText(t("On")));
    }
    const ix = row("brain", t("Search by meaning"), s.semanticSearch ? t("On · counting…") : t("Off — only by words"),
      s.semanticSearch ? true : null, t("Open"), "index");
    if (s.semanticSearch) {
      const V = this.plugin.vault;
      Promise.all([V.indexSize(), V.pendingCount(), V.indexIsStale()]).then(([n, w, stale]) => {
        ix.setText(stale ? t("Made with another model — rebuild it")
          : w ? t("{0} in the index · {1} waiting", n, w) : t("{0} in the index · up to date", n));
        if (stale) ix.closest(".oa-st").className = "oa-st is-warn";
      }).catch(() => ix.setText(t("On")));
    }
    const tg = s.telegram || {};
    row("send", "Telegram", tg.enabled ? t("The bot answers") : t("Off"), tg.enabled ? true : null, tg.enabled ? t("Open") : t("Set up"), "telegram");
    const sc = (s.scenarios || []).filter((x) => x.enabled).length;
    const au = (s.automations || []).filter((x) => x.enabled).length;
    row("wand-2", t("Scenarios"), t("{0} phrases, {1} on a schedule", sc, au), null, t("Open"), "scenarios");

    // The account: Unlimited and top-ups, right where the balance is seen.
    if (hasKey && s.provider === "obsimind") {
      if (this._acct) this._acct.stop();
      this._acct = accountCard(c, this.plugin, () => {
        const un = this.plugin.spend.account && this.plugin.spend.account.unlim;
        const b = this.plugin.spend.balance;
        aiState.setText(`${t(p.label)} · ${s.models[s.provider] || p.model} · ` +
          (un ? t("Unlimited until {0}", billingDay(un.until)) : `${Math.round(b)} ₽`));
      });
    }

    /* The panel: three choices about where and how it opens — all that was
       left of the Interface tab once the obvious switches went. */
    new Setting(c).setName(t("The panel")).setHeading();
    new Setting(c)
      .setName(t("How the panel opens"))
      .addDropdown((d) => {
        d.addOption("reactor", t("Voice first — one big dial"));
        d.addOption("chat", t("Text — a conversation to read"));
        d.setValue(s.viewMode).onChange(async (v) => { s.viewMode = v; await this.plugin.saveSettings(); this.plugin.refreshViews(); });
      });
    new Setting(c)
      .setName(t("Where the panel opens"))
      .addDropdown((d) => {
        d.addOption("right", t("Right sidebar"));
        d.addOption("left", t("Left sidebar"));
        d.addOption("main", t("Main area (as a tab)"));
        d.setValue(s.viewLocation).onChange(async (v) => { s.viewLocation = v; await this.plugin.saveSettings(); });
      });
    new Setting(c).setName(t("Open on startup"))
      .addToggle((x) => x.setValue(s.openOnStartup).onChange(async (v) => { s.openOnStartup = v; await this.plugin.saveSettings(); }));
    const upd = new Setting(c)
      .setName(t("Tell me when an update is out"))
      .setDesc(t("Looks at the latest release twice a day and says so — no need to check Community plugins by hand."))
      .addToggle((x) => x.setValue(s.updateCheck !== false).onChange(async (v) => { s.updateCheck = v; await this.plugin.saveSettings(); }));
    upd.addButton((b) => b.setButtonText(t("Check now")).onClick(async () => {
      b.setDisabled(true).setButtonText(t("Checking…"));
      const m = await this.plugin.updates.check({ force: true }).catch(() => null);
      b.setDisabled(false).setButtonText(t("Check now"));
      upd.setDesc(m ? t("Update available: {0}", m.version) : t("Elton AI {0} is the latest version.", this.plugin.manifest.version));
    }));
    new Setting(c)
      .setName(t("Language"))
      .addDropdown((d) => {
        d.addOption("auto", t("Follow Obsidian"));
        d.addOption("ru", "Русский");
        d.addOption("en", "English");
        d.setValue(s.lang).onChange(async (v) => {
          s.lang = v; setLang(v === "auto" ? null : v);
          await this.plugin.saveSettings();
          this.plugin.applyLanguage();
          this.display();
        });
      });

    // The way back to whoever makes this, where people look for it: the
    // first tab. Book Reader does the same with its own bot.
    const fb = c.createDiv({ cls: "oa-fb" });
    setIcon(fb.createDiv({ cls: "oa-fb-icon" }), "message-circle");
    const fbt = fb.createDiv({ cls: "oa-fb-text" });
    fbt.createDiv({ cls: "oa-fb-title", text: t("Something not working? An idea?") });
    fbt.createDiv({ cls: "oa-fb-desc", text: t("Write to the Telegram bot @elton_feedback_bot — a plain message is enough, a screenshot helps. Complaints, ideas and «this does not work» all go there, and every one is read.") });
    const fbb = fb.createEl("button", { cls: "mod-cta", text: t("Write to the bot") });
    fbb.onclick = () => openFeedback();

    const foot = c.createDiv({ cls: "oa-set-foot" });
    foot.createDiv({ cls: "oa-set-foot-title", text: `Elton AI ${this.plugin.manifest.version}` });
    foot.createDiv({ text: t("Your notes stay in your vault. Only the text needed to answer a question is sent to the provider you chose, and the index is made by the service chosen on the Index tab. With local models, nothing leaves your machine at all.") });
    const by = foot.createDiv({ cls: "oa-onb-card-by" });
    by.appendText(t("Made by Elton") + " · ");
    const a = by.createEl("a", { text: siteLabel(), href: siteUrl() });
    a.setAttr("target", "_blank");
    a.setAttr("rel", "noopener");
    by.appendText(" · ");
    const wn = by.createEl("a", { text: t("What’s new in {0}", WHATS_NEW), href: "#" });
    wn.onclick = (e) => { e.preventDefault(); new WhatsNewModal(this.app, this.plugin, this.plugin.manifest.version).open(); };
  }

  /* ── AI: where answers come from, and who is answering ──── */
  tabAI(c) {
    const s = this.s;
    this.tabConnection(c);
    new Setting(c).setName(t("The assistant")).setHeading();
    this.tabPersona(c);

    /* Conversations: out of «Advanced» in 5.0. People asked where their
       conversations go, and the history button only lists what is saved. */
    new Setting(c).setName(t("Conversations")).setHeading();
    new Setting(c)
      .setName(t("Save conversations"))
      .setDesc(t("Each conversation becomes a note — the history button in the panel lists them, and any one can be opened and carried on. Off, a conversation is gone when you close the panel."))
      .addToggle((x) => x.setValue(s.saveConversations).onChange(async (v) => { s.saveConversations = v; await this.plugin.saveSettings(); this.display(); }));
    if (s.saveConversations) {
      this.folderField(
        new Setting(c).setName(t("Conversations folder"))
          .setDesc(t("One note per conversation, named after the assistant and the time. Empty means a folder called «{0}», created the first time something is saved.", t("Assistant conversations"))),
        () => s.conversationFolder,
        async (v) => { s.conversationFolder = v.trim().replace(/^\/+|\/+$/g, ""); await this.plugin.saveSettings(); },
        t("Assistant conversations"));
    }

    this.advanced(c, "ai", (a) => {
      new Setting(a)
        .setName(t("Show what it cost"))
        .setDesc(t("A quiet line under each answer: what left your balance and how many tokens it took."))
        .addToggle((x) => x.setValue(s.showCost).onChange(async (v) => { s.showCost = v; await this.plugin.saveSettings(); this.display(); }));
      if (s.showCost && this.plugin.spend) {
        a.createDiv({ cls: "oa-index-status", text: t("Spent this session") + ": " + this.plugin.spend.sessionLine() });
      }
    });
  }

  /* ── access ─────────────────────────────────────────────── */
  tabAccess(c) {
    const s = this.s;
    const V = this.plugin.vault;

    c.createDiv({ cls: "oa-lead", text: t("What the assistant may do with your notes. A switched-off permission is not a request it is asked to respect — the tool simply does not exist for it.") });
    accessCards(c, s, async (id) => { applyAccessPreset(s, id); await this.plugin.saveSettings(); this.display(); });

    new Setting(c).setName(t("Private folders")).setHeading();
    c.createDiv({ cls: "oa-hint", text: t("Never read, never searched, never indexed, never sent — even when the note is open on your screen. Health, money, other people's details, anything under an agreement.") });
    folderChips(c, this.app,
      () => V.privateList(),
      async (list) => {
        s.privateFolders = list.join("\n");
        await this.plugin.saveSettings();
        V.index = null;
        V._map = null;
      },
      t("None yet."));
    const hidden = V.privateList();
    if (hidden.length) {
      let n = 0;
      try { n = this.app.vault.getMarkdownFiles().filter((f) => V.isPrivate(f.path)).length; } catch { n = 0; }
      c.createDiv({ cls: "oa-hint", text: (n === 1 ? t("1 note is hidden from the assistant right now.") : t("{0} notes are hidden from the assistant right now.", n)) });
    }

    /* The answer to "can I trust it with my notes": everything it changed,
       with the way back, one tap each. */
    /* Folded: someone whose assistant works every day had twelve rows here
       on every visit. The summary line says whether there is anything to
       look at; the list is one click away. */
    new Setting(c).setName(t("Changes by the assistant")).setHeading();
    c.createDiv({ cls: "oa-hint", text: t("Each change is saved before it is made. Undo puts the note back exactly as it was before that change — from here, from the answer, or from the phone.") });
    const fold = c.createEl("details", { cls: "oa-journal-fold" });
    const sum = fold.createEl("summary", { text: t("Edit history") });
    const count = sum.createSpan({ cls: "oa-journal-count" });
    const jl = fold.createDiv({ cls: "oa-journal" });
    (async () => {
      try {
        const items = await this.plugin.journal.listShown(30);
        const week = items.filter((e) => !e.undone && Date.now() - e.at < 7 * 864e5).length;
        count.setText(items.length ? (week ? " · " + t("{0} this week", week) : " · " + t("nothing this week")) : " · " + t("nothing yet"));
      } catch { /* the list still opens */ }
    })();
    let drawn = false;
    fold.addEventListener("toggle", () => { if (fold.open && !drawn) { drawn = true; this.drawJournal(jl); } });

    new Setting(c).setName(t("Your vault")).setHeading();
    const grid = c.createDiv({ cls: "oa-tiles" });
    const tplFolder = V.templateFolder();
    let tplCount = 0;
    try { tplCount = V.templates().length; } catch { tplCount = 0; }
    this.tile(grid, {
      icon: "folder-tree",
      name: t("Where things live"),
      facts: [
        [s.newNoteFolder ? tail(s.newNoteFolder) : t("new notes: by meaning"), !!s.newNoteFolder],
        [(s.dailyFolder || V.dailyFolder()) ? tail(s.dailyFolder || V.dailyFolder()) : t("no daily notes"), !!(s.dailyFolder || V.dailyFolder())],
        [tplFolder ? tail(tplFolder) : t("no templates"), !!tplFolder],
      ],
      build: (m) => this.groupFolders(m),
    });
    this.tile(grid, {
      icon: "map",
      name: t("What it knows about your vault"),
      facts: s.vaultMap === false
        ? [[t("off — it files notes blind"), false]]
        : [[t("map on"), true], [tplCount ? t("{0} templates", tplCount) : t("no templates found"), !!tplCount], [s.vaultNotes ? t("your notes added") : t("nothing from you"), !!s.vaultNotes]],
      build: (m) => this.groupMap(m),
    });
    const web = s.webSearch && (s.provider === "obsimind" || s.provider === "openrouter");
    this.tile(grid, {
      icon: "search",
      name: t("Search and the web"),
      facts: [[t("by words"), true], [t("by meaning"), !!s.semanticSearch], [t("the web"), !!web]],
      build: (m) => this.groupSearch(m),
    });

    /* The three cards cover what people choose. The fold stays only for
       someone already using it — a hand-made mix or «confirm every edit» —
       so they can still see and undo it; everyone else never meets it. */
    if (accessPreset(s) === "custom" || s.confirmEveryEdit) this.advanced(c, "access", (a) => {
      a.createDiv({ cls: "oa-hint", text: t("Each permission on its own, for when none of the three levels fits.") });
      const tog = (name, key, desc) => new Setting(a).setName(name).setDesc(desc || "")
        .addToggle((x) => x.setValue(!!s[key]).onChange(async (v) => { s[key] = v; await this.plugin.saveSettings(); this.display(); }));
      tog(t("Read notes"), "canRead", t("Search and read. Without this it can only chat — it won't see your vault at all."));
      tog(t("Create notes"), "canCreate");
      tog(t("Edit notes"), "canEdit", t("Change existing notes. Every edit is backed up first, so \"undo that\" always works."));
      tog(t("Delete notes"), "canDelete", t("Even with this on, every deletion stops and waits for you to confirm from the keyboard. It can never delete anything on its own."));
      tog(t("Manage tabs and windows"), "canControlUI", t("Let it open notes beside each other, open web pages inside the vault and close tabs you're done with."));
      tog(t("Confirm every edit"), "confirmEveryEdit", t("Ask before writing anything, not just before deleting. Safer, slower."));
    });
  }

  /** The last changes the assistant made, newest first, each with Undo. */
  async drawJournal(box) {
    box.empty();
    const J = this.plugin.journal;
    if (!J) return;
    const items = (await J.listShown(12)) || [];
    if (!items.length) { box.createDiv({ cls: "oa-journal-empty", text: t("Nothing changed yet.") }); return; }
    const where = { connector: t("from the phone"), telegram: t("in Telegram"), panel: t("on this computer"), mcp: t("by an agent over MCP") };
    for (const e of items) {
      const r = box.createDiv({ cls: "oa-jr" + (e.undone ? " is-undone" : "") });
      const b = r.createDiv({ cls: "oa-jr-body" });
      b.createDiv({ cls: "oa-jr-name", text: changeLabel(e) });
      b.createDiv({ cls: "oa-jr-sub", text: [whenWord(e.at), where[e.channel] || ""].filter(Boolean).join(" · ") });
      if (!e.undone && e.kind !== "delete") {
        const op = r.createEl("button", { text: t("Open") });
        op.onclick = () => {
          const f = this.app.vault.getAbstractFileByPath(e.path);
          if (f instanceof TFile) { try { this.app.setting.close(); } catch { /* fine */ } this.app.workspace.getLeaf(false).openFile(f); }
        };
      }
      const un = r.createEl("button", { text: e.undone ? t("Undone") : t("Undo") });
      un.disabled = !!e.undone;
      let insist = false;
      un.onclick = async () => {
        un.disabled = true;
        const res = await J.undo(e.id, { force: insist });
        if (!res.ok && res.changed && !insist) {
          // The person wrote in it since. Say so, and let a second press insist.
          insist = true;
          un.disabled = false;
          un.setText(t("Delete it anyway"));
          un.addClass("mod-warning", "oa-danger");
          new Notice(res.text, 6000);
          return;
        }
        new Notice(res.text);
        this.drawJournal(box);
      };
    }
  }

  save(rerender) {
    return async () => { await this.plugin.saveSettings(); if (rerender) this.display(); };
  }


  /**
   * A fold for settings almost nobody changes.
   *
   * Every one of these earned its place, and together they still made the
   * page unreadable — the eye has to walk past a dozen dials it will never
   * touch to reach the one it came for. Folding them keeps the capability and
   * loses the wall. Open state is remembered per section for the life of the
   * settings tab, so adjusting two things in a row doesn't mean two clicks.
   */
  advanced(c, key, build) {
    this._openAdv = this._openAdv || {};
    const box = c.createDiv({ cls: "oa-adv" + (this._openAdv[key] ? " is-open" : "") });
    const head = box.createEl("button", { cls: "oa-adv-head" });
    head.createSpan({ cls: "oa-adv-caret", text: "›" });
    head.createSpan({ text: t("Advanced") });
    head.setAttr("aria-expanded", this._openAdv[key] ? "true" : "false");
    head.onclick = () => { this._openAdv[key] = !this._openAdv[key]; this.display(); };
    if (this._openAdv[key]) build(box.createDiv({ cls: "oa-adv-body" }));
    return box;
  }

  /** A text field that suggests real folders as you type. */
  folderField(setting, get, set, placeholder) {
    setting.addText((tx) => {
      tx.setPlaceholder(placeholder || "").setValue(get());
      const commit = async (v) => { await set(String(v || "").trim().replace(/^\/+|\/+$/g, "")); };
      tx.onChange(commit);
      new PathSuggest(tx.inputEl, () => allFolders(this.app), commit);
    });
    return setting;
  }

  /** The same, for pointing at a single file. */
  fileField(setting, get, set, ext, placeholder) {
    setting.addText((tx) => {
      tx.setPlaceholder(placeholder || "").setValue(get());
      const commit = async (v) => { await set(String(v || "").trim()); };
      tx.onChange(commit);
      new PathSuggest(tx.inputEl, () => allFiles(this.app, ext), commit);
    });
    return setting;
  }

  /* ── connection ─────────────────────────────────────────── */
  tabConnection(c) {
    const s = this.s;
    new Setting(c)
      .setName(t("AI provider"))
      .setDesc(t("Where requests go. All four speak the same protocol — switching keeps your other settings."))
      .addDropdown((d) => {
        Object.entries(PROVIDERS).forEach(([id, p]) => d.addOption(id, t(p.label)));
        d.setValue(s.provider).onChange(async (v) => {
          s.provider = v;
          // A model list fetched from the old address says nothing about the
          // new one, and neither does the user's choice to type one by hand.
          this._models = null;
          this._custom = false;
          await this.plugin.saveSettings();
          this.display();
        });
      });

    const p = PROVIDERS[s.provider];

    if (p.needsKey) {
      new Setting(c)
        .setName(t("API key"))
        .setDesc(t("Stored in this vault's plugin folder in plain text, like every Obsidian plugin. Don't put it in a vault you share or sync publicly."))
        .addText((tx) => {
          tx.inputEl.type = "password";
          tx.setPlaceholder(t("Paste your key here")).setValue(s.keys[s.provider] || "")
            .onChange(async (v) => { s.keys[s.provider] = v.trim(); await this.plugin.saveSettings(); });
        });
    }

    // Elton AI's address is part of the service rather than something to
    // configure, so the field is not shown at all.
    if (!p.fixedBase) {
      new Setting(c)
        .setName(t("Server address"))
        .setDesc(s.provider === "local" ? t("Ollama's default is http://localhost:11434/v1 · LM Studio's is http://localhost:1234/v1") : "")
        .addText((tx) => tx.setValue(s.bases[s.provider] || "").onChange(async (v) => {
          s.bases[s.provider] = v.trim() || PROVIDERS[s.provider].base;
          await this.plugin.saveSettings();
        }));
    }

    this.modelSetting(c);

    new Setting(c).addButton((b) => b.setButtonText(t("Test connection")).onClick(async () => {
      b.setButtonText(t("Checking…")).setDisabled(true);
      try {
        await this.plugin.ai.chat([{ role: "user", content: "Reply with the single word: ok" }], { maxTokens: 10 });
        new Notice(t("Connection works"));
      } catch (e) {
        new Notice(t("Connection failed: {0}", e.message), 8000);
      } finally { b.setButtonText(t("Test connection")).setDisabled(false); }
    }));

    // Voice needs a cloud provider; a local model can neither hear nor speak.
    if (s.provider === "local") {
      new Setting(c).setName(t("Cloud fallback for voice")).setHeading();
      new Setting(c)
        .setDesc(t("A local model can't transcribe speech or speak. Point this at a cloud key and voice keeps working while text stays local."))
        .addToggle((x) => x.setValue(s.cloudFallback.enabled).onChange(async (v) => {
          s.cloudFallback.enabled = v; await this.plugin.saveSettings(); this.display();
        }));
      if (s.cloudFallback.enabled) {
        new Setting(c).setName(t("AI provider")).addDropdown((d) => {
          Object.entries(PROVIDERS).filter(([id]) => id !== "local").forEach(([id, pr]) => d.addOption(id, t(pr.label)));
          d.setValue(s.cloudFallback.provider).onChange(async (v) => { s.cloudFallback.provider = v; await this.plugin.saveSettings(); });
        });
        new Setting(c).setName(t("API key")).addText((tx) => {
          tx.inputEl.type = "password";
          tx.setValue(s.cloudFallback.key).onChange(async (v) => { s.cloudFallback.key = v.trim(); await this.plugin.saveSettings(); });
        });
      }
    }
  }

  /**
   * The model picker.
   *
   * A named list where one exists, a text box where it doesn't — and the text
   * box stays reachable either way, because a curated list that cannot be
   * escaped is a list that goes stale the week a new model ships.
   */
  modelSetting(c) {
    const s = this.s;
    const current = s.models[s.provider] || "";
    const choices = modelChoices(s.provider);
    // Whatever the server told us this session outranks the built-in list:
    // it is the truth about that particular address.
    const fetched = (this._models && this._models.length) ? this._models.map((id) => ({ id, note: "" })) : null;
    const list = fetched || choices;
    const known = list.some((m) => m.id === current);
    // The text box is showing when there is no list to pick from, when the
    // user asked for it, or when nothing is chosen yet — never leaving the
    // dropdown parked on "Another model…" with no way to type one.
    const useCustom = !list.length || !!this._custom || !current;

    const setting = new Setting(c)
      .setName(t("Model"))
      .setDesc(t("The model that answers and calls tools. It must support tool calling, or the assistant can only chat."));

    if (list.length) {
      setting.addDropdown((d) => {
        // With Unlimited on, the models it covers say so right in the list.
        const unl = s.provider === "obsimind" && this.plugin.spend && this.plugin.spend.account && this.plugin.spend.account.unlim;
        const tag = (id) => (unl && UNLIM.free.includes(id) ? " · ♾ " + t("no meter with Unlimited") : "");
        for (const m of list) d.addOption(m.id, (m.note ? `${m.id} — ${t(m.note)}` : m.id) + tag(m.id));
        // A model saved before this list existed, or typed by hand, must not
        // silently turn into something else just because it is not on it.
        if (current && !known) d.addOption(current, `${current} — ${t("your own")}`);
        d.addOption("__custom__", t("Another model…"));
        d.setValue(current || "__custom__");
        d.onChange(async (v) => {
          if (v === "__custom__") { this._custom = true; this.display(); return; }
          this._custom = false;
          s.models[s.provider] = v;
          await this.plugin.saveSettings();
          this.display();
        });
      });
    }

    if (useCustom) {
      new Setting(c)
        .setName(list.length ? t("Model id") : " ")
        .setDesc(list.length ? t("Exactly as the provider spells it, for example anthropic/claude-sonnet-4.6.") : "")
        .addText((tx) => {
          tx.setPlaceholder(PROVIDERS[s.provider].model);
          tx.setValue(current).onChange(async (v) => {
            s.models[s.provider] = v.trim();
            await this.plugin.saveSettings();
          });
        });
    }

    // Only where the question can actually be asked — the Elton AI proxy
    // answers 405 to it, and a button that always fails is worse than none.
    if (canListModels(s.provider)) {
      setting.addExtraButton((b) => b.setIcon("refresh-cw").setTooltip(t("Refresh model list")).onClick(async () => {
        b.setDisabled(true);
        try {
          const got = await this.plugin.ai.listModels();
          if (!got.length) { new Notice(t("No models found at that address. Is the server running?")); return; }
          new Notice(t("Found {0} models", got.length));
          this._models = got;
          this._custom = false;
          this.display();
        } catch (e) {
          new Notice(t("Connection failed: {0}", e.message));
        } finally { b.setDisabled(false); }
      }));
    }

    // A second, quicker model for the searching. Measured through the proxy on
    // the same request: choosing a tool takes Sonnet 2.6s and Gemini Flash
    // 0.9s, and both choose the same tool. That step repeats two to four times
    // a turn, so it is most of the wait before the assistant starts talking.
    const auto = FAST_MODELS[s.provider];
    if (auto) {
      new Setting(c)
        .setName(t("Quick model for searching"))
        .setDesc(t("Finding the right notes is a lot of small decisions, and a quick model makes them just as well as a clever one — about three times faster. The answer itself is still written by the model above."))
        .addDropdown((d) => {
          d.addOption("auto", t("Automatic ({0})", auto));
          for (const m of modelChoices(s.provider)) d.addOption(m.id, `${m.id} — ${t(m.note)}`);
          d.addOption("", t("Off — one model for everything"));
          d.setValue(s.fastModel == null ? "auto" : s.fastModel)
            .onChange(async (v) => { s.fastModel = v; await this.plugin.saveSettings(); });
        });
    }
  }

  /* ── persona ────────────────────────────────────────────── */
  tabPersona(c) {
    const s = this.s;
    new Setting(c)
      .setName(t("What should it be called?"))
      .setDesc(t("The assistant answers to this name and uses it when it introduces itself."))
      .addText((tx) => tx.setValue(s.assistantName).onChange(async (v) => {
        s.assistantName = v || "Elton AI"; await this.plugin.saveSettings(); this.plugin.refreshViews();
      }));

    new Setting(c)
      .setName(t("How should it address you?"))
      .setDesc(t("Your name, so it doesn't have to say \"you\" for everything. Leave empty to stay anonymous."))
      .addText((tx) => tx.setValue(s.userName).onChange(async (v) => { s.userName = v; await this.plugin.saveSettings(); }));

    new Setting(c)
      .setName(t("Character"))
      .setDesc(t("Sets the tone of every reply."))
      .addDropdown((d) => {
        d.addOption("calm", t("Calm and precise"));
        d.addOption("warm", t("Warm and chatty"));
        d.addOption("blunt", t("Short and blunt"));
        d.addOption("custom", t("Custom"));
        d.setValue(s.persona).onChange(async (v) => { s.persona = v; await this.plugin.saveSettings(); this.display(); });
      });

    if (s.persona === "custom") {
      new Setting(c)
        .setName(t("Custom character"))
        .setDesc(t("Describe how it should behave. Replaces the preset above."))
        .addTextArea((tx) => {
          tx.inputEl.rows = 4;
          tx.setValue(s.personaCustom).onChange(async (v) => { s.personaCustom = v; await this.plugin.saveSettings(); });
        });
    }

    new Setting(c)
      .setName(t("Answer length"))
      .setDesc(t("How much the assistant may write in one go. If an answer still runs past it, the rest is fetched and joined on — you never get a sentence that stops mid-word. Longer answers cost more tokens."))
      .addDropdown((d) => {
        d.addOption("900", t("Short — a few paragraphs"));
        d.addOption("2000", t("Normal — a full explanation"));
        d.addOption("4000", t("Long — detailed and thorough"));
        d.setValue(String(s.replyTokens));
        d.onChange(async (v) => { s.replyTokens = Number(v); await this.plugin.saveSettings(); });
      });

    new Setting(c).setName(t("Context note")).setHeading();
    // The warning goes above the field, not below it: after you have typed
    // your medical history into a box, being told not to is too late.
    c.createDiv({ cls: "oa-warn", text: t("⚠ This note is sent to your AI provider with every single request. Never put passwords, keys, financial or medical records, or anything about other people in it. Keep it to what you would say out loud in a meeting.") });

    new Setting(c)
      .setDesc(t("A note the assistant reads before every reply — your projects, your goals, how you like things phrased. Path inside the vault."))
      .addText((tx) => tx.setPlaceholder("Context.md").setValue(s.contextNote)
        .onChange(async (v) => { s.contextNote = v.trim(); await this.plugin.saveSettings(); }))
      .addExtraButton((b) => b.setIcon("file-plus").setTooltip(t("Create this note")).onClick(async () => {
        const path = normalizePath(s.contextNote || "Context.md");
        let f = this.app.vault.getAbstractFileByPath(path);
        if (!f) {
          await this.plugin.vault.ensureFolder(path.split("/").slice(0, -1).join("/"));
          f = await this.app.vault.create(path, `# ${t("Context note")}\n\n`);
          s.contextNote = path;
          await this.plugin.saveSettings();
          this.display();
        }
        if (f instanceof TFile) this.app.workspace.getLeaf(false).openFile(f);
      }));
  }

  /* ── voice ──────────────────────────────────────────────── */
  tabVoice(c) {
    const s = this.s;
    new Setting(c)
      .setName(t("Voice replies"))
      .setDesc(t("Read answers out loud. Turn off for a text-only assistant."))
      .addToggle((x) => x.setValue(s.voiceEnabled).onChange(async (v) => { s.voiceEnabled = v; await this.plugin.saveSettings(); this.display(); }));

    /* What language you speak to it in.
       Stated rather than detected: a short clip of Russian is regularly heard
       as Polish, and what comes back is your own sentence spelled in a
       language you do not read. */
    new Setting(c)
      .setName(t("The language you speak"))
      .setDesc(t("What your speech is transcribed as. Left on the interface language, which is right unless you read the plugin in one language and talk to it in another."))
      .addDropdown((d) => {
        d.addOption("", t("Same as the interface"));
        d.addOption("ru", t("Russian"));
        d.addOption("en", t("English"));
        d.setValue(s.speechLang || "").onChange(async (v) => { s.speechLang = v; await this.plugin.saveSettings(); });
      });

    // Before the early return below: this is about talking TO it, which works
    // whether or not it talks back.
    this.holdKeySetting(c);

    if (!s.voiceEnabled) return;

    new Setting(c)
      .setName(t("Speech engine"))
      .addDropdown((d) => {
        d.addOption("cloud", t("Cloud voice (best quality, costs tokens)"));
        d.addOption("system", t("System voice (free, offline)"));
        d.setValue(s.ttsEngine).onChange(async (v) => { s.ttsEngine = v; await this.plugin.saveSettings(); this.display(); });
      });

    if (s.ttsEngine === "cloud") {
      // Only the voices this provider's speech engine accepts. Offering the
      // full list across vendors is how a valid-looking choice ends up
      // producing a 500 and a silent drop to the system voice.
      const cfg = ttsProfileFor(s.provider === "local" ? s.cloudFallback.provider : s.provider);
      new Setting(c)
        .setName(t("Cloud voice"))
        .setDesc(t("Voices your provider offers. Puck is lively and reads Russian well."))
        .addDropdown((d) => {
          cfg.voices.forEach((v) => d.addOption(v, v));
          d.setValue(pickVoice(cfg, s.cloudVoice))
            .onChange(async (v) => { s.cloudVoice = v; await this.plugin.saveSettings(); });
        });
    }

    new Setting(c)
      .setName(t("Speech speed"))
      .addSlider((sl) => sl.setLimits(0.6, 1.6, 0.05).setValue(s.speechSpeed).setDynamicTooltip()
        .onChange(async (v) => { s.speechSpeed = v; await this.plugin.saveSettings(); }));

    new Setting(c).addButton((b) => b.setButtonText(t("Test the voice")).onClick(async () => {
      new Notice(t("Speaking a test phrase…"));
      await this.plugin.speaker.say(
        LANG === "ru"
          ? `Здравствуйте. Меня зовут ${s.assistantName}. Я готов к работе.`
          : `Hello. My name is ${s.assistantName}. I'm ready when you are.`);
    }));

    this.advanced(c, "voice", (a) => {
      new Setting(a)
        .setName(t("Show the answer as text"))
        .setDesc(t("The written answer arrives before the voice reaches it, so you read it and then hear it again. Off, the text keeps pace with the speech and the rest is a tap away. On, the whole answer appears at once."))
        .addToggle((x) => x.setValue(s.showReplyText).onChange(async (v) => {
          s.showReplyText = v; await this.plugin.saveSettings(); this.plugin.refreshViews();
        }));
      // Name and description on one row, not a bare heading above a nameless
      // toggle: a `setHeading` at the top of a fold sits flush against the
      // fold's own button with nothing under it, so it read as a label that
      // had slipped out of its card.
      new Setting(a)
        .setName(t("Let me interrupt"))
        .setDesc(t("Start talking while it's speaking and it stops immediately to listen. Off by default: it keeps a microphone open while it talks, and through speakers rather than headphones it hears itself and stops on its own first sentence. Clicking the reactor stops it either way."))
        .addToggle((x) => x.setValue(s.allowInterrupt).onChange(async (v) => {
          s.allowInterrupt = v; await this.plugin.saveSettings(); this.plugin.refreshViews(); this.display();
        }));


      new Setting(a)
        .setName(t("Sound while you wait"))
        .setDesc(t("A quiet pulse while an answer is being prepared, so the silence doesn't read as a freeze."))
        .addToggle((x) => x.setValue(s.waitingSound).onChange(async (v) => {
          s.waitingSound = v; await this.plugin.saveSettings(); this.display();
        }));

      if (s.waitingSound) {
        new Setting(a)
          .setName(t("Waiting sound volume"))
          .addSlider((sl) => sl.setLimits(0.05, 1, 0.05).setValue(s.waitingVolume).setDynamicTooltip()
            .onChange(async (v) => { s.waitingVolume = v; await this.plugin.saveSettings(); }))
          .addExtraButton((b) => b.setIcon("play").setTooltip(t("Play it")).onClick(() => {
            // One pass. Passes are fifteen seconds apart now, so waiting for
            // a second one would be a preview that is mostly silence.
            this.plugin.ambience.stop();
            this.plugin.ambience.start(s.waitingVolume);
            window.setTimeout(() => this.plugin.ambience.stop(), 2400);
          }));

      }

    });
  }

  /* Hold a key and talk, from anywhere.
     Not an Obsidian hotkey, and it cannot be: Obsidian tells a command when a
     key goes down and never when it comes up, so "hold" has no end. This one
     is watched directly, which is also why it is captured by pressing it
     rather than typed. */
  holdKeySetting(c) {
    const s = this.s;
    new Setting(c).setName(t("Hold a key and talk")).setHeading();
    c.createDiv({ cls: "oa-note", text: t("Works anywhere in Obsidian, from any note. Hold the keys, say what you want, let go — the panel opens itself if it was closed. It is a combination the plugin watches directly, so it is set by pressing it rather than by typing it.") });

    const hkSetting = new Setting(c)
      .setName(t("Key combination"))
      .setDesc(hotkeyLabel(s.holdKey));
    hkSetting.addButton((b) => {
      b.setButtonText(s.holdKey ? t("Change") : t("Set")).onClick(() => {
        b.setButtonText(t("Press the keys…")).setDisabled(true);
        const grab = async (e) => {
          const hk = hotkeyFromEvent(e);
          e.preventDefault();
          e.stopPropagation();
          // Modifiers alone are not a combination — keep listening.
          if (!hk) return;
          window.removeEventListener("keydown", grab, true);
          if (hk.code === "Escape") { this.display(); return; }
          s.holdKey = hk;
          await this.plugin.saveSettings();
          this.display();
        };
        window.addEventListener("keydown", grab, true);
      });
    });
    if (s.holdKey) {
      hkSetting.addExtraButton((x) => x.setIcon("trash-2").setTooltip(t("Turn it off")).onClick(async () => {
        s.holdKey = null; await this.plugin.saveSettings(); this.display();
      }));
    }
  }

  /**
   * A tile that opens a window full of settings.
   *
   * A square rather than a row: four of them sit two-up on a settings page and
   * fill the width instead of leaving two thirds of it empty, and the facts
   * have somewhere to go. No chevron — the whole tile is the button, and an
   * arrow that is not itself clickable is an invitation to click the wrong
   * thing.
   */
  tile(c, { icon, name, facts, build }) {
    // A div, not a button. Themes style `button` heavily — this vault's gives
    // them a fixed height and a panel background — and a two-line tile inside
    // one collapses to a single row with its own contents spilling over the
    // top of the next tile. Which is exactly what happened. `clickable` puts
    // the keyboard behaviour back.
    const el = clickable(c.createDiv({ cls: "oa-tile" }));
    const head = el.createDiv({ cls: "oa-tile-head" });
    const mark = head.createDiv({ cls: "oa-tile-icon" });
    setIcon(mark, icon);
    head.createDiv({ cls: "oa-tile-name", text: name });

    const row = el.createDiv({ cls: "oa-tile-facts" });
    for (const [label, on] of facts) {
      if (!label) continue;
      row.createSpan({ cls: "oa-chip" + (on ? " is-on" : ""), text: label });
    }

    // The tile's own facts come from the settings inside it, so the tab is
    // redrawn once the window is done with.
    el.onclick = () => {
      // Held on the tab so `redrawGroup` can reach it: a control inside the
      // window that changes what else belongs there redraws the window.
      this._group = new SettingsGroupModal(this.app, name, build, () => {
        this._group = null;
        this.display();
      });
      this._group.open();
    };
  }

  /**
   * A section heading inside a group window.
   *
   * Obsidian's own `setHeading()` draws a full-width rule and dilutes the text
   * to the same grey as the descriptions around it — in a window it reads as
   * another disabled setting rather than as a divider. This is the opposite:
   * small, dark, tightly spaced, with the air above it doing the separating.
   */
  section(c, text) {
    c.createDiv({ cls: "oa-sec", text });
  }

  /* ── group: where things live ───────────────────────────── */
  groupFolders(c) {
    const s = this.s;
    c.createDiv({ cls: "oa-note", text: t("These three decide where a new note lands and what shape it takes. Left empty, the assistant guesses — and a guess is how a project note ends up in the vault root with nothing linking to it.") });

    this.folderField(
      new Setting(c).setName(t("Folder for new notes")).setDesc(t("Where notes the assistant creates end up when it has no better idea.")),
      () => s.newNoteFolder,
      async (v) => { s.newNoteFolder = v; await this.plugin.saveSettings(); },
      "Inbox");

    const foundDaily = this.plugin.vault.dailyFolder();
    this.folderField(
      new Setting(c).setName(t("Daily notes folder"))
        .setDesc(!s.dailyFolder && foundDaily
          ? t("Lets it answer \"what did I do yesterday\". Taken from your Obsidian daily notes settings: {0}", foundDaily)
          : t("Lets it answer \"what did I do yesterday\". Empty means the folder from your Obsidian daily notes settings.")),
      () => s.dailyFolder,
      async (v) => { s.dailyFolder = v; await this.plugin.saveSettings(); },
      "Daily");

    const foundTpl = this.plugin.vault.templateFolder();
    this.folderField(
      new Setting(c).setName(t("Templates folder"))
        .setDesc(!s.templateFolder && foundTpl
          ? t("The assistant reads a template before creating a note of that kind, so a project note comes out looking like your other project notes. Found on its own: {0}", foundTpl)
          : t("The assistant reads a template before creating a note of that kind, so a project note comes out looking like your other project notes. Empty means it asks the Templates or Templater plugin where they are.")),
      () => s.templateFolder,
      async (v) => {
        s.templateFolder = v;
        this.plugin.vault._map = null;    // the map lists the templates
        await this.plugin.saveSettings();
      },
      "Templates");

    /* Which template an ordinary note is built on.
       Shown as a setting because the guess is good but not always right, and
       because the consequence of a wrong guess — every new note in the wrong
       shape — is worth being able to see and correct. */
    let all = [];
    try { all = this.plugin.vault.templates(); } catch { all = []; }
    if (all.length) {
      const found = this.plugin.vault.standardTemplate();
      new Setting(c)
        .setName(t("Template for ordinary notes"))
        .setDesc(t("The assistant is shown this one with every request, so a note it writes comes out with your properties, headings and buttons rather than as bare text. A project or a book has its own template — it reads those itself."))
        .addDropdown((d) => {
          d.addOption("", t("Work it out ({0})", found ? found.basename : t("nothing suitable found")));
          for (const f of all) d.addOption(f.path, f.basename);
          d.addOption("-", t("Don't use one"));
          d.setValue(s.standardTemplate || "").onChange(async (v) => {
            s.standardTemplate = v; await this.plugin.saveSettings(); this.redrawGroup();
          });
        });
    }

    // What it found in there, listed. A templates folder that turns out to be
    // empty is otherwise a silent failure.
    let names = [];
    try { names = all.map((f) => f.basename); } catch { names = []; }
    if (names.length) {
      const box = c.createDiv({ cls: "oa-note" });
      box.createDiv({ cls: "oa-note-title", text: t("Templates it can build from: {0}", names.length) });
      box.createDiv({ text: names.join(" · ") });
    } else if (foundTpl || s.templateFolder) {
      c.createDiv({ cls: "oa-note", text: t("No templates in that folder yet.") });
    }
  }

  /* ── group: the map ─────────────────────────────────────── */
  groupMap(c) {
    const s = this.s;

    new Setting(c)
      .setName(t("Learn the vault's structure"))
      .setDesc(t("Folds a map of your vault into every request — the folders, what is in them, which templates exist. This is what stops it filing a project note in the root and inventing a shape for it."))
      .addToggle((x) => x.setValue(s.vaultMap !== false).onChange(async (v) => {
        s.vaultMap = v;
        this.plugin.vault._map = null;
        await this.plugin.saveSettings();
        this.redrawGroup();
      }));

    if (s.vaultMap === false) return;

    c.createDiv({ cls: "oa-map-how", text: t("Nothing here was written by hand or asked of a model. The plugin walks the file list Obsidian already keeps: folders with how many notes are under each, the folders one level in, the contents of your templates folder, and the daily-notes folder from your Obsidian settings. It costs nothing, rebuilds itself when the vault changes, and goes into every request as the text below.") });

    let map = "";
    try { map = this.plugin.vault.describeVault(); } catch (e) { map = String(e.message); }
    c.createDiv({ cls: "oa-map-body", text: map });

    new Setting(c)
      .setName(t("Anything it should know about your system"))
      .setDesc(t("Read the map above; whatever it cannot tell from folder names, write here. \"Projects live in 1. Projects, one note each, always linked from the MOC\" is the kind of thing that saves a dozen wrong guesses."))
      .addTextArea((tx) => {
        tx.inputEl.rows = 5;
        tx.inputEl.addClass("oa-auto-prompt");
        tx.setValue(s.vaultNotes || "").onChange(async (v) => { s.vaultNotes = v; await this.plugin.saveSettings(); });
      });

    /* Описание может лежать заметкой в самом хранилище — так его привозит
       шаблон. Сказать об этом надо здесь: иначе человек видит пустое поле
       и думает, что ассистент ничего о хранилище не знает. */
    const guide = this.plugin.vault.guideNote();
    if (guide) {
      const box = c.createDiv({ cls: "oa-note" });
      box.createDiv({
        cls: "oa-note-title",
        text: s.vaultNotes
          ? t("The note «{0}» is being ignored", guide.basename)
          : t("Taken from the note «{0}»", guide.basename),
      });
      box.createDiv({
        text: s.vaultNotes
          ? t("The field above is filled in, and what you wrote wins. Clear it to go back to the note: {0}", guide.path)
          : t("The field above is empty, so the description is read from this note in your vault: {0}", guide.path),
      });
    }
  }

  /* ── group: search and the web ──────────────────────────── */
  groupSearch(c) {
    const s = this.s;

    /* Search by meaning moved out in 5.0: it is the one part with a cost, a
       wait and a button, and four clicks deep was too far for it. What is
       left here points at it, so nobody who knew the old way gets lost. */
    this.section(c, t("In your notes"));
    c.createDiv({ cls: "oa-note", text: t("Word search is always on: it builds itself from your vault in a second, costs nothing and needs no key.") });
    new Setting(c)
      .setName(t("Search by meaning"))
      .setDesc(s.semanticSearch ? t("On. The index, its button and its settings have a tab of their own now.") : t("Off. Switch it on, and the index itself, on the Index tab."))
      .addButton((b) => b.setButtonText(t("Open the index")).setCta().onClick(() => {
        if (this._group) this._group.close();
        this.go("index");
      }));

    this.section(c, t("Outside your notes"));

    // Only the two providers that route through OpenRouter can search the web;
    // for the others the switch would be a promise the transport can't keep.
    const webCapable = s.provider === "obsimind" || s.provider === "openrouter";
    if (!webCapable) {
      c.createDiv({ cls: "oa-note", text: t("Only Elton AI and OpenRouter can search the web. Switch to one of them on the AI tab to turn this on.") });
      return;
    }
    new Setting(c)
      .setName(t("Search the web"))
      .setDesc(t("Let the assistant look things up online — news, facts, anything outside your vault. Answers are still grounded in your notes first."))
      .addToggle((x) => x.setValue(s.webSearch).onChange(async (v) => {
        s.webSearch = v; await this.plugin.saveSettings(); this.redrawGroup();
      }));
  }

  /** Connections → Apify: the one key behind video and article links. */
  tabApify(c) {
    const root = c.createDiv({ cls: "oa-ix" });
    const head = root.createDiv({ cls: "oa-ix-head" });
    setIcon(head.createDiv({ cls: "oa-ix-mark" }), "link");
    const ht = head.createDiv({ cls: "oa-ix-headtext" });
    ht.createDiv({ cls: "oa-ix-title", text: t("Videos and articles by link") });
    ht.createDiv({ cls: "oa-ix-sub", text: t("Send a link in the chat — get the gist. Apify reads YouTube subtitles and pages that only open in a browser.") });
    this.youtubeKey(root);
  }

  /**
   * YouTube links: one key, three steps written out, a button that checks it.
   * The person brings their own Apify key — the free plan's monthly credit
   * covers plenty of videos, and nothing goes through us.
   */
  youtubeKey(c) {
    const s = this.s;
    const has = !!String(s.apifyKey || "").trim();
    const set = new Setting(c)
      .setName(this._tab === "connections" ? t("Apify key") : t("Videos and articles by link"))
      .setDesc(has
        ? t("On. Send a link to a YouTube video or an article and get the gist — videos with clickable time codes.")
        : t("Articles by link already work. For YouTube videos — and pages that need a browser — add a free Apify key: sign up at apify.com, open Settings → API & Integrations, copy the token and paste it here."));
    set.addText((tx) => {
      tx.inputEl.type = "password";
      tx.setPlaceholder(t("Paste the Apify token")).setValue(s.apifyKey || "").onChange(async (v) => {
        s.apifyKey = v.trim(); await this.plugin.saveSettings();
      });
      // The segment's dot and the button follow the key once the field is left.
      tx.inputEl.addEventListener("change", () => this.redrawHere());
    });
    set.addButton((b) => b.setButtonText(has ? t("Check") : t("Get a key")).onClick(async () => {
      const key = String(s.apifyKey || "").trim();
      if (!key) { window.open(APIFY_KEY_PAGE); return; }
      b.setDisabled(true);
      try {
        const r = await requestUrl({ url: "https://api.apify.com/v2/users/me", headers: { Authorization: "Bearer " + key }, throw: false });
        new Notice(r.status === 200 ? t("The Apify key works.") : t("Apify did not accept this key — copy it again, without spaces."));
      } catch {
        new Notice(t("Could not reach Apify. Check the internet connection."));
      }
      b.setDisabled(false);
      this.redrawHere();
    }));
  }

  /** Redraw where the setting lives: its window, or the tab itself. */
  redrawHere() {
    if (this._group) this.redrawGroup(); else this.display();
  }

  /**
   * Redraw the window a group is currently living in.
   *
   * Some of these settings decide whether others exist at all — turning off
   * the map hides the map, choosing a scope reveals a folder list. Inside a
   * window that means redrawing the window, never the settings page behind it:
   * `display()` from in here rebuilt the tab under the modal and threw its
   * scroll position away for nothing.
   */
  redrawGroup() {
    if (this._group) this._group.draw();
  }


  /* ── saved tasks: by phrase, and by clock ───────────────── */

  /**
   * Scenarios and automations on one tab.
   *
   * They are the same object with a different trigger — a saved brief that
   * fires when you say a phrase, or when a time comes round. Two tabs each
   * holding one list of cards was two places to look for the same thing.
   */
  tabTasks(c) {
    const sub = c.createDiv({ cls: "oa-subtabs" });
    const which = this._task === "auto" ? "auto" : "scen";
    const mk = (id, label) => {
      const el = sub.createDiv({ cls: "oa-subtab" + (which === id ? " is-on" : ""), text: label });
      el.onclick = () => { this._task = id; this.display(); };
    };
    mk("scen", t("By phrase"));
    mk("auto", t("On a schedule"));
    const body = c.createDiv();
    if (which === "auto") this.tabAutomations(body);
    else this.tabScenarios(body);
  }

  /* ── scenarios ──────────────────────────────────────────── */
  tabScenarios(c) {
    const s = this.s;
    if (!Array.isArray(s.scenarios)) s.scenarios = [];

    c.createDiv({ cls: "oa-lead", text: t("A short phrase for a long request. Say «wrap up the day» — and the assistant gets the whole brief behind it, the same way from the panel, the phone and Telegram.") });

    if (!s.scenarios.length) {
      c.createDiv({ cls: "oa-auto-empty", text: t("No scenarios yet — pick one below to start.") });
    }
    const list = c.createDiv({ cls: "oa-list" });
    s.scenarios.forEach((sc) => this.scenarioRow(list, sc));

    // How a phrase is matched — for whoever wonders, folded away for the rest.
    const how = c.createEl("details", { cls: "oa-how" });
    how.createEl("summary", { text: t("How a phrase is matched") });
    how.createDiv({ text: t("A one-word trigger fires only when it is the whole thing you said. Two words or more also fire inside a longer sentence, so \"what was I thinking\" catches \"listen, what was I thinking about yesterday\". Anything you say around the trigger is passed along as context.") });

    /* Adding is a gallery, not a dropdown: a name in a list says nothing,
       a card with what it does is a reason to add it. */
    new Setting(c).setName(t("Add a scenario")).setHeading();
    const have = new Set(s.scenarios.map((x) => (x.name || "").trim()));
    const p = scenarioPresets();
    const gal = c.createDiv({ cls: "oa-gallery" });
    const card = (key) => {
      const pr = p[key];
      const added = key !== "custom" && have.has((pr.name || "").trim());
      const el = clickable(gal.createDiv({ cls: "oa-gcard" + (added ? " is-added" : "") }));
      el.createDiv({ cls: "oa-gcard-emoji", text: pr.emoji || "✨" });
      el.createDiv({ cls: "oa-gcard-name", text: key === "custom" ? t("Your own") : pr.name });
      el.createDiv({ cls: "oa-gcard-text", text: key === "custom" ? t("A blank scenario: your phrase, your brief.") : firstSentence(pr.prompt) });
      if (added) el.createDiv({ cls: "oa-gcard-tag", text: t("already added") });
      el.onclick = async () => {
        const fresh = newScenario(key);
        s.scenarios.push(fresh);
        await this.plugin.saveSettings();
        this.plugin.refreshViews();
        this.display();
        new ScenarioEditModal(this.app, this.plugin, fresh, () => this.display()).open();
      };
    };
    for (const key of ["custom", "project", "tidy", "next", "brief", "thoughts", "today", "wrapup", "week", "inbox", "loose", "explain", "links", "quiz", "forgotten", "draft"]) {
      if (p[key]) card(key);
    }
  }

  /** One line per scenario: name, its phrases as chips, run and switch. */
  scenarioRow(c, sc) {
    const s = this.s;
    const row = c.createDiv({ cls: "oa-row" + (sc.enabled ? "" : " is-off") });
    const open = () => new ScenarioEditModal(this.app, this.plugin, sc, () => this.display()).open();

    const main = clickable(row.createDiv({ cls: "oa-row-main" }));
    main.createSpan({ cls: "oa-row-emoji", text: sc.emoji || "✨" });
    const body = main.createDiv({ cls: "oa-row-body" });
    body.createDiv({ cls: "oa-row-name", text: sc.name || t("Custom scenario") });
    const phrases = String(sc.triggers || "").split(",").map((x) => x.trim()).filter(Boolean);
    const sub = body.createDiv({ cls: "oa-row-chips" });
    if (!sc.prompt) sub.createSpan({ cls: "oa-row-sub", text: t("Empty — write what it should ask for") });
    else if (!phrases.length) sub.createSpan({ cls: "oa-row-sub", text: t("No trigger phrase — button only") });
    else {
      phrases.slice(0, 3).forEach((ph) => sub.createSpan({ cls: "oa-phrase", text: "«" + ph + "»" }));
      if (phrases.length > 3) sub.createSpan({ cls: "oa-row-sub", text: "+" + (phrases.length - 3) });
    }
    main.onclick = open;

    const tools = row.createDiv({ cls: "oa-row-tools" });
    const run = tools.createEl("button", { cls: "oa-row-btn" });
    setIcon(run, "play");
    run.setAttr("aria-label", t("Run now"));
    run.onclick = async () => {
      const view = await this.plugin.activateView();
      if (view) view.runScenario(sc);
    };
    const del = tools.createEl("button", { cls: "oa-row-btn is-danger" });
    setIcon(del, "trash-2");
    del.setAttr("aria-label", t("Delete this scenario"));
    // Twice to delete: the second press is the confirmation.
    let armed = false;
    del.onclick = async () => {
      if (!armed) { armed = true; del.addClass("is-armed"); del.setAttr("aria-label", t("Press again to delete")); window.setTimeout(() => { armed = false; del.removeClass("is-armed"); }, 2500); return; }
      s.scenarios = s.scenarios.filter((x) => x.id !== sc.id);
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
      this.display();
    };
    const sw = tools.createDiv({ cls: "oa-row-switch" });
    new Setting(sw).addToggle((x) => x.setValue(!!sc.enabled).onChange(async (v) => {
      sc.enabled = v;
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
      this.display();
    }));
  }

  /* ── automations ────────────────────────────────────────── */
  tabAutomations(c) {
    const s = this.s;
    if (!Array.isArray(s.automations)) s.automations = [];

    c.createDiv({ cls: "oa-lead", text: t("The assistant works on its own at the time you choose — a morning digest in today's note, a weekly catch-up, anything you write down as a request. The result lands in a note, in Telegram or in the phone app.") });

    if (!s.automations.length) {
      c.createDiv({ cls: "oa-auto-empty", text: t("Nothing on a schedule yet — pick one below.") });
    }
    const list = c.createDiv({ cls: "oa-list" });
    s.automations.forEach((a) => this.automationRow(list, a));

    new Setting(c).setName(t("Add on a schedule")).setHeading();
    const p = automationPresets();
    const gal = c.createDiv({ cls: "oa-gallery" });
    const icon = { digest: "☀️", catchup: "🗞️", custom: "⏰" };
    for (const key of ["digest", "catchup", "custom"]) {
      const pr = p[key];
      const el = clickable(gal.createDiv({ cls: "oa-gcard" }));
      el.createDiv({ cls: "oa-gcard-emoji", text: icon[key] });
      el.createDiv({ cls: "oa-gcard-name", text: key === "custom" ? t("Your own") : pr.name });
      el.createDiv({ cls: "oa-gcard-text", text: key === "custom" ? t("Any request, at any time and on any days.") : `${pr.time} · ${firstSentence(pr.prompt)}` });
      el.onclick = async () => {
        const fresh = newAutomation(key);
        s.automations.push(fresh);
        await this.plugin.saveSettings();
        this.display();
        new AutomationEditModal(this.app, this.plugin, fresh, () => this.display()).open();
      };
    }
  }

  /** One line per automation: what it is, when it fires, whether it is on. */
  automationRow(c, a) {
    const s = this.s;
    const row = c.createDiv({ cls: "oa-row" + (a.enabled ? "" : " is-off") });

    const main = clickable(row.createDiv({ cls: "oa-row-main" }));
    main.createSpan({ cls: "oa-row-emoji", text: "⏰" });
    const body = main.createDiv({ cls: "oa-row-body" });
    body.createDiv({ cls: "oa-row-name", text: a.name || t("Custom automation") });
    body.createDiv({ cls: "oa-row-sub", text: this.scheduleSummary(a) });
    main.onclick = () => new AutomationEditModal(this.app, this.plugin, a, () => this.display()).open();

    const tools = row.createDiv({ cls: "oa-row-tools" });
    const run = tools.createEl("button", { cls: "oa-row-btn" });
    setIcon(run, "play");
    run.setAttr("aria-label", t("Run now"));
    run.onclick = async () => {
      run.setAttr("disabled", "true");
      // The "running…" notice belongs to the scheduler, so a run started by
      // the clock shows it too — not only one started from this button.
      try { await this.plugin.scheduler.run(a, { manual: true }); }
      catch (e) { new Notice(t("Something went wrong: {0}", e.message), 8000); }
      finally { run.removeAttribute("disabled"); }
    };
    const del = tools.createEl("button", { cls: "oa-row-btn is-danger" });
    setIcon(del, "trash-2");
    del.setAttr("aria-label", t("Delete this automation"));
    del.onclick = async () => {
      s.automations = s.automations.filter((x) => x.id !== a.id);
      await this.plugin.saveSettings();
      this.display();
    };
    const sw = tools.createDiv({ cls: "oa-row-switch" });
    new Setting(sw).addToggle((x) => x.setValue(!!a.enabled).onChange(async (v) => {
      a.enabled = v; await this.plugin.saveSettings(); this.display();
    }));
  }

  dayLabels() { return [t("Sun"), t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat")]; }

  scheduleSummary(a) {
    const L = this.dayLabels();
    const when = (!a.days || !a.days.length) ? t("Every day")
      : [1, 2, 3, 4, 5, 6, 0].filter((d) => a.days.includes(d)).map((d) => L[d]).join(", ");
    // Where it lands belongs on the summary line: an automation that messages
    // your phone at 08:30 is a different thing from one that quietly writes a
    // note, and you should not have to open it to tell them apart.
    /* Whether it is going to run, on the line you already look at.
       "It didn't fire" took a look inside data.json to explain, and the answer
       was a field nothing on screen ever mentioned. */
    const ran = a.lastRun === todayKey();
    const state = !a.enabled ? t("off")
      : ran ? t("already ran today")
      : this.plugin.scheduler.due(a) ? t("due — runs within a minute")
      : t("waiting");
    return `${a.time || "--:--"} · ${when}${a.telegram ? " · ✈️" : ""} · ${state}`;
  }

  /* ── the phone ──────────────────────────────────────────────
   *
   * One question per block, top to bottom: is it on, how do I connect,
   * which phones are connected. Everything visited once a year — the
   * quick-capture key, the relay address, test buttons — is folded.
   * ────────────────────────────────────────────────────────── */
  tabConnector(c) {
    const s = this.s;
    if (!s.connector) s.connector = { enabled: false, code: "", server: "https://app.eltonlabs.org" };
    const cn = s.connector;
    if (typeof cn.quick !== "string") cn.quick = "";
    if (typeof cn.quickFolder !== "string") cn.quickFolder = "";
    if (cn.quickTo !== "daily") cn.quickTo = "note";

    // The queue is answered by the computer that holds the vault; a switch
    // here on a phone would switch nothing on.
    if (isMobile()) {
      const box = c.createDiv({ cls: "oa-note" });
      box.createDiv({ cls: "oa-note-title", text: t("Set this up on your computer") });
      box.createDiv({ text: t("The browser talks to the computer that holds your vault, so a phone is where you write TO it, not where it runs.") });
      box.createDiv({ text: cn.enabled ? t("It is switched on for this vault.") : t("The connector is not switched on yet.") });
      return;
    }

    /* ── 1. the state, big ─────────────────────────────────── */
    const b = this.plugin.connector;
    const on = !!(cn.enabled && cn.code);
    const hero = c.createDiv({ cls: "oa-phone-hero" + (on ? (b.lastError ? " is-warn" : " is-on") : "") });
    setIcon(hero.createDiv({ cls: "oa-phone-icon" }), "smartphone");
    const txt = hero.createDiv({ cls: "oa-phone-txt" });
    txt.createDiv({ cls: "oa-phone-title", text: on ? t("The phone app is on") : t("The phone app is off") });
    txt.createDiv({ cls: "oa-phone-sub", text: !on
      ? t("Your vault in your pocket: a feed of your notes, your folders and the assistant. The answers come from this computer.")
      : b.lastError ? b.constructor.errorText(b.lastError)
      : t("This computer is listening. Notes stay here; the phone only asks.") });
    // Нет ключа или он чужой — сразу и дорога к ключу.
    if (on && (b.lastError === "no-key" || b.lastError === "bad-key")) {
      txt.createEl("a", { cls: "oa-phone-key", text: t("Get a key in the bot") + " →",
        href: "https://t.me/elton_ai_obsidian_bot?start=gift" });
    }
    const sw = hero.createDiv({ cls: "oa-phone-sw" });
    new Setting(sw).addToggle((x) => x.setValue(!!cn.enabled).onChange(async (v) => {
      cn.enabled = v;
      if (v && !cn.code) cn.code = newConnectorCode();
      await this.plugin.saveSettings();
      if (v) this.plugin.connector.restart(); else this.plugin.connector.stop();
      this.display();
    }));

    if (!on) {
      c.createDiv({ cls: "oa-hint", text: t("Works while Obsidian is open here. Anything sent while it is closed waits in a queue and arrives when you open the vault.") });
      return;
    }

    /* ── 2. how to connect: three steps and the code ───────── */
    new Setting(c).setName(t("Connect a phone")).setHeading();
    const steps = c.createDiv({ cls: "oa-steps" });
    const addr = cn.server.replace(/^https?:\/\//, "");
    const step = (n, title, render) => {
      const r = steps.createDiv({ cls: "oa-step" });
      r.createDiv({ cls: "oa-step-n", text: String(n) });
      const body = r.createDiv({ cls: "oa-step-body" });
      body.createDiv({ cls: "oa-step-title", text: title });
      if (render) render(body);
    };
    const copyBtn = (parent, value, label) => {
      const btn = parent.createEl("button", { cls: "oa-copy" });
      setIcon(btn.createSpan(), "copy");
      btn.createSpan({ text: label || t("Copy") });
      btn.onclick = async () => {
        try { await navigator.clipboard.writeText(value); btn.lastChild.setText(t("Copied")); }
        catch { btn.lastChild.setText(t("Could not copy")); }
        window.setTimeout(() => { btn.lastChild.setText(label || t("Copy")); }, 1600);
      };
    };
    step(1, t("Open this address on the phone"), (el) => {
      const line = el.createDiv({ cls: "oa-step-line" });
      line.createSpan({ cls: "oa-addr", text: addr });
      copyBtn(line, cn.server);
    });
    step(2, t("Add it to the home screen"), (el) => {
      el.createDiv({ cls: "oa-step-text", text: t("iPhone: Share → Add to Home Screen. Android: the browser menu → Install app. No app store and no account.") });
    });
    step(3, t("Open it from the home screen and type the code"), (el) => {
      const line = el.createDiv({ cls: "oa-step-line" });
      const code = line.createSpan({ cls: "oa-code is-hidden", text: cn.code });
      const eye = line.createEl("button", { cls: "oa-copy", attr: { "aria-label": t("Show") } });
      setIcon(eye, "eye");
      eye.onclick = () => code.toggleClass("is-hidden", !code.hasClass("is-hidden"));
      copyBtn(line, cn.code);
      el.createDiv({ cls: "oa-step-text", text: t("The code is a password: anyone who has it can write to your vault. Keep it to yourself.") });
    });

    /* ── 3. who is connected ───────────────────────────────── */
    new Setting(c).setName(t("Connected devices")).setHeading();
    const devBox = c.createDiv({ cls: "oa-cn-devs" });
    const drawDevices = async () => {
      devBox.empty();
      devBox.createDiv({ cls: "oa-cn-dev-none", text: t("Loading…") });
      const list = await this.plugin.connector.listDevices();
      devBox.empty();
      if (!list.length) devBox.createDiv({ cls: "oa-cn-dev-none", text: t("Nothing connected yet. Type the code on your phone.") });
      for (const d of list) {
        const row = devBox.createDiv({ cls: "oa-cn-dev" });
        setIcon(row.createDiv({ cls: "oa-cn-dev-icon" }), d.name === QUICK_NAME ? "zap" : /iPhone|Android|iPad/.test(d.name || "") ? "smartphone" : "monitor");
        const left = row.createDiv({ cls: "oa-cn-dev-body" });
        left.createDiv({ cls: "oa-cn-dev-name", text: d.name === QUICK_NAME ? t("Quick capture button") : (d.name || t("Device")) });
        left.createDiv({ cls: "oa-cn-dev-when", text: t("last seen {0}", whenWord(d.seen))
          + " · " + (!this.plugin.connector.isApproved(d.id) ? t("waiting for your approval")
            : d.name === QUICK_NAME ? t("can only create a note") : d.pub && d.paired ? t("encrypted") : t("no encryption — reconnect it")) });
        if (!this.plugin.connector.isApproved(d.id)) {
          row.addClass("is-pending");
          const allow = row.createEl("button", { cls: "mod-cta", text: t("Allow") });
          allow.onclick = async () => { await this.plugin.connector.approveDevice(d.id); drawDevices(); };
        }
        const off = row.createEl("button", { text: t("Disconnect") });
        off.onclick = async () => {
          off.setText(t("Disconnecting…"));
          off.disabled = true;
          await this.plugin.connector.dropDevice(d.id);
          if (d.id === cn.quick) { cn.quick = ""; await this.plugin.saveSettings(); }
          drawDevices();
        };
      }
      const foot = devBox.createDiv({ cls: "oa-cn-dev-foot" });
      foot.createEl("button", { text: t("Refresh the list") }).onclick = () => drawDevices();
      if (list.length) {
        const all = foot.createEl("button", { cls: "mod-warning oa-danger", text: t("Disconnect all") });
        let armed = false;
        all.onclick = async () => {
          if (!armed) { armed = true; all.setText(t("Disconnect all — press again")); return; }
          all.disabled = true;
          all.setText(t("Disconnecting…"));
          for (const d of list) await this.plugin.connector.dropDevice(d.id).catch(() => {});
          cn.quick = "";
          await this.plugin.saveSettings();
          this.display();
        };
      }
    };
    drawDevices();

    /* ── 4. what the feed leaves out ───────────────────────── */
    /* Asked for by a subscriber: daily notes and board cards crowded the
       feed he opens to reread his summaries. Only the phone's view changes:
       search, chat and the Folders tab still see everything. */
    new Setting(c).setName(t("Hide from the feed")).setHeading();
    c.createDiv({ cls: "oa-hint", text: t("These notes stay out of the feed and the circles above it. The assistant still finds and reads them, and they are still in the Folders tab.") });
    const lines = (v) => String(v || "").split("\n").map((x) => x.trim()).filter(Boolean);
    const feedChanged = async () => { await this.plugin.saveSettings(); const br = this.plugin.connector && this.plugin.connector.browser; if (br) br._deck = null; };
    folderChips(c, this.app, () => lines(s.feedHideFolders),
      async (list) => { s.feedHideFolders = list.join("\n"); await feedChanged(); },
      t("No folders."), "folder-x");
    folderChips(c, this.app, () => lines(s.feedHideTags),
      async (list) => { s.feedHideTags = list.join("\n"); await feedChanged(); },
      t("No tags."), "tag", true);
    new Setting(c).setName(t("Daily notes"))
      .setDesc(t("Today's note keeps its circle at the start of the row."))
      .addToggle((x) => x.setValue(!!s.feedHideDaily).onChange(async (v) => { s.feedHideDaily = v; await feedChanged(); }));
    new Setting(c).setName(t("Kanban boards"))
      .setDesc(t("The boards themselves. Card notes go by folder or tag."))
      .addToggle((x) => x.setValue(s.feedHideBoards !== false).onChange(async (v) => { s.feedHideBoards = v; await feedChanged(); }));

    /* The other way round, for someone who only wants to reread a few
       folders: list them here and nothing else reaches the feed. */
    new Setting(c).setName(t("Show only")).setHeading();
    c.createDiv({ cls: "oa-hint", text: t("Empty means the whole vault. Add folders or tags here and the feed shows only notes from them; what is hidden above stays hidden.") });
    folderChips(c, this.app, () => lines(s.feedOnlyFolders),
      async (list) => { s.feedOnlyFolders = list.join("\n"); await feedChanged(); },
      t("No folders."), "folder-check");
    folderChips(c, this.app, () => lines(s.feedOnlyTags),
      async (list) => { s.feedOnlyTags = list.join("\n"); await feedChanged(); },
      t("No tags."), "tag", true);

    /* ── folded: everything else ───────────────────────────── */
    this.advanced(c, "connector", (a) => {
      this.section(a, t("Quick capture"));
      a.createDiv({ cls: "oa-hint", text: t("A key for a phone button or widget: it can only create a note, nothing else. No reading, no editing, no deleting — the assistant is not even started.") });
      new Setting(a)
        .setName(t("Where a quick note lands"))
        .addDropdown((d) => d
          .addOption("note", t("A new note"))
          .addOption("daily", t("A line in today's note"))
          .setValue(cn.quickTo)
          .onChange(async (v) => { cn.quickTo = v; await this.plugin.saveSettings(); this.display(); }));
      if (cn.quickTo === "note") {
        this.folderField(
          new Setting(a).setName(t("Folder for quick notes"))
            .setDesc(t("Start typing and pick from your own folders. Empty means the folder for new notes from Access → Where things live.")),
          () => cn.quickFolder || "",
          async (v) => { cn.quickFolder = v; await this.plugin.saveSettings(); },
          "Inbox");
      }
      const qbox = a.createDiv({ cls: "oa-note oa-cn-card" });
      const paintQuick = (token) => {
        qbox.empty();
        if (token) {
          qbox.createDiv({ cls: "oa-note-title", text: t("Paste this into the shortcut on your phone:") });
          qbox.createDiv({ cls: "oa-cn-code", text: token });
          copyBtn(qbox.createDiv({ cls: "oa-cn-dev-foot" }), token);
          qbox.createDiv({ text: t("The key is shown once. Lost it — revoke and create a new one.") });
        } else {
          qbox.createDiv({ text: cn.quick ? t("Quick capture is on. The key is stored on the phone, not here.") : t("The key has not been created yet — press the button below.") });
        }
      };
      paintQuick("");
      new Setting(a)
        .addButton((x) => x.setButtonText(t("Create the key")).onClick(async () => {
          x.setDisabled(true);
          try {
            const r = await this.plugin.connector.makeQuickKey();
            cn.quick = r.device || "";
            await this.plugin.saveSettings();
            paintQuick(r.token);
            drawDevices();
          } catch (e) {
            const why = String((e && e.message) || e);
            // A bare status code means nothing to anyone; the bridge knows the words.
            new Notice(t("Could not create the key: {0}", /^[0-9]{3}$/.test(why) ? ConnectorBridge.errorText(why) : why), 12000);
          } finally { x.setDisabled(false); }
        }))
        .addButton((x) => x.setButtonText(t("Revoke")).setWarning().onClick(async () => {
          if (cn.quick) await this.plugin.connector.dropDevice(cn.quick).catch(() => {});
          cn.quick = "";
          await this.plugin.saveSettings();
          this.display();
        }));

      this.section(a, t("Connection"));
      new Setting(a)
        .setName(t("Check the connection"))
        .setDesc(t("Asks the relay whether it hears this computer right now."))
        .addButton((x) => x.setButtonText(t("Check")).onClick(async () => {
          x.setButtonText(t("Checking…")).setDisabled(true);
          try {
            const r = await this.plugin.connector.req("/api/status?code=" + encodeURIComponent(cn.code));
            new Notice(t("The server answers. Waiting in the queue: {0}", r.queued), 6000);
          } catch (e) {
            new Notice(t("The server is unreachable: {0}", e.message), 8000);
          } finally { x.setButtonText(t("Check")).setDisabled(false); }
        }));
      new Setting(a)
        .setName(t("Check notifications reach the phone"))
        .setDesc(t("Sends a test notification to every phone where notifications are on. Switch them on in the app itself."))
        .addButton((x) => x.setButtonText(t("Send a test")).onClick(async () => {
          x.setButtonText(t("Sending…")).setDisabled(true);
          try {
            const ok = await this.plugin.connector.notify(t("Test"), t("If you can read this, notifications are working."), "auto");
            new Notice(ok ? t("Sent. Look at your phone.") : t("Nobody has switched notifications on in the app yet."), 6000);
          } finally { x.setButtonText(t("Send a test")).setDisabled(false); }
        }));
      new Setting(a)
        .setName(t("New connection code"))
        .setDesc(t("Every connected phone is disconnected at once and has to type the new code. For when the old one has leaked."))
        .addButton((x) => x.setButtonText(t("Make a new code")).setWarning().onClick(async () => {
          cn.code = newConnectorCode();
          await this.plugin.saveSettings();
          this.plugin.connector.restart();
          this.display();
        }));
      new Setting(a)
        .setName(t("Relay address"))
        .setDesc(t("Where the browser and this computer meet. Change it only if you run your own relay."))
        .addText((tx) => tx.setValue(cn.server).onChange(async (v) => {
          cn.server = v.trim() || "https://app.eltonlabs.org";
          await this.plugin.saveSettings();
        }));

      this.section(a, t("Privacy"));
      a.createDiv({ cls: "oa-hint", text: t("Everything is encrypted end to end. The phone and this computer exchange public keys through the relay and each works out the shared secret on its own side, so the relay carries ciphertext it cannot read.") });
      a.createDiv({ cls: "oa-hint", text: t("The secret is different for every device, so one phone cannot read another's messages. A device connected before encryption existed keeps working without it until reconnected — the list above says which is which.") });
    });
  }

  /* ── telegram ───────────────────────────────────────────── */
  tabTelegram(c) {
    const s = this.s;
    if (!s.telegram) s.telegram = { enabled: false, token: "", userId: "" };
    const tg = s.telegram;

    c.createDiv({ cls: "oa-note", text: t("Write to your vault from your phone. A bot you own passes your messages — typed or spoken — to this assistant, and sends its answers back. It has the same access to your notes as the panel does.") });

    /* Nothing to set up from a phone.
       The bridge deliberately does not run here — settings sync, so switching
       it on at the desk would otherwise start a second poller in your pocket,
       and Telegram gives each message to whoever asks first. Showing the
       controls anyway would mean a token field that changes nothing and a
       toggle that appears not to work. */
    if (isMobile()) {
      const box = c.createDiv({ cls: "oa-note" });
      box.createDiv({ cls: "oa-note-title", text: t("Set this up on your computer") });
      box.createDiv({ text: t("The bot is answered by the computer that holds your vault — that is the whole point of it, and it is why a phone is where you write TO the bot rather than where it runs. These settings are on the Telegram tab there.") });
      box.createDiv({ text: this.plugin.settings.telegram && this.plugin.settings.telegram.enabled
        ? t("It is switched on for this vault, so your computer answers whenever Obsidian is open on it.")
        : t("It is not switched on yet.") });
      return;
    }

    // Straight facts about reachability, no advice attached. Someone in Russia
    // discovering this only after setting the whole thing up would fairly
    // conclude the plugin was broken.
    const warn = c.createDiv({ cls: "oa-warn" });
    warn.setText(t("⚠ Access to Telegram is restricted by some providers in Russia, and connections to it may be slow or fail entirely. If Telegram does not open normally on this computer, the bot will not answer reliably either."));

    const card = c.createDiv({ cls: "oa-onb-card" });
    const left = card.createDiv();
    left.createDiv({ cls: "oa-onb-card-title", text: t("Connect a bot") });
    left.createDiv({ cls: "oa-onb-card-sub", text: t("Four steps, with what you'll see at each one. No experience with Telegram bots needed.") });
    const go = card.createEl("button", { cls: "mod-cta", text: t("Set up Telegram") });
    go.onclick = () => new TelegramSetupModal(this.app, this.plugin, () => this.display()).open();

    new Setting(c)
      .setName(t("Answer messages"))
      .setDesc(t("Only while Obsidian is open on this computer. Anything sent while it is closed arrives the next time you open the vault."))
      .addToggle((x) => x.setValue(!!tg.enabled).onChange(async (v) => {
        tg.enabled = v;
        await this.plugin.saveSettings();
        if (v) this.plugin.telegram.restart(); else this.plugin.telegram.stop();
        this.display();
      }));

    new Setting(c)
      .setName(t("Bot token"))
      .setDesc(t("From BotFather. It is a password — anyone holding it can talk to your bot."))
      .addText((tx) => {
        tx.inputEl.type = "password";
        tx.setPlaceholder(t("Paste the token from BotFather")).setValue(tg.token || "")
          .onChange(async (v) => { tg.token = v.trim(); await this.plugin.saveSettings(); });
      });

    const status = c.createDiv({ cls: "oa-index-status" });
    const paint = () => {
      const b = this.plugin.telegram;
      status.setText(isMobile() ? t("This is a phone — the bot runs on the computer that holds the vault.")
        : !tg.token ? t("No token yet.")
        : !tg.enabled ? t("Switched off.")
        : b.lastError ? t("Telegram refused the token: {0}", b.lastError)
        : !tg.userId ? t("Waiting for /start. Send it from the phone you want to use.")
        : b.running ? t("Listening. Linked to your Telegram account.")
        : t("Not running — reopen the vault or switch it off and on."));
    };
    paint();

    new Setting(c)
      .addButton((b) => b.setButtonText(t("Check the token")).onClick(async () => {
        b.setButtonText(t("Checking…")).setDisabled(true);
        try {
          const me = await this.plugin.telegram.api("getMe", {});
          new Notice(t("Works — the bot is @{0}. Now go and say /start to it.", me.username || me.first_name), 8000);
        } catch (e) {
          new Notice(t("Telegram refused the token: {0}", e.message), 8000);
        } finally { b.setButtonText(t("Check the token")).setDisabled(false); paint(); }
      }))
      .addButton((b) => b.setButtonText(t("Send me a test message")).onClick(async () => {
        try {
          // Not "hello". This is the one place to find out whether formatting
          // survives the trip: a heading, a list and a fold, all in one tap.
          const demo = [
            `## ${t("This is {0}, speaking from your vault. Everything works.", s.assistantName)}`,
            "",
            t("If you can read this as a heading and the list below as a list, formatting is working."),
            "",
            "- " + t("Search and read your notes"),
            "- " + t("Create and edit them"),
            "- " + t("Listen to voice messages"),
            "",
            `<details><summary>${t("A fold, like the one your sources arrive in")}</summary>`,
            "",
            "- " + t("Tap it to open."),
            "",
            "</details>",
          ].join("\n");
          const sent = await this.plugin.telegram.push(demo);
          new Notice(sent ? t("Sent.") : t("Nobody is linked yet — send /start to the bot first."));
        } catch (e) { new Notice(t("Something went wrong: {0}", e.message), 8000); }
      }));

    if (tg.userId) {
      new Setting(c)
        .setName(t("Linked account"))
        .setDesc(t("The only Telegram account this bot answers. Clearing it lets the next person to send /start take over — do that only if it is you."))
        .addText((tx) => tx.setValue(String(tg.userId)).setDisabled(true))
        .addExtraButton((b) => b.setIcon("trash-2").setTooltip(t("Forget the linked account")).onClick(async () => {
          tg.userId = "";
          await this.plugin.saveSettings();
          this.display();
        }));
    }

    new Setting(c)
      .setName(t("Show an animation while it thinks"))
      .setDesc(t("An answer takes tens of seconds. A moving picture appears the moment you write, its caption says what the assistant is doing right now — searching, reading, writing — and it disappears when the answer arrives."))
      .addToggle((x) => x.setValue(tg.thinkingGif !== false).onChange(async (v) => {
        tg.thinkingGif = v; await this.plugin.saveSettings(); this.display();
      }));

    this.advanced(c, "telegram", (a) => {
      if (tg.thinkingGif !== false) {
        new Setting(a)
          .setName(t("Your own animation"))
          .setDesc(t("A link to a .gif or .mp4. Empty means the built-in one. It is uploaded once and then reused from Telegram's own storage."))
          .addText((tx) => tx.setPlaceholder(t("Link to a GIF")).setValue(tg.thinkingGifUrl || "")
            .onChange(async (v) => {
              tg.thinkingGifUrl = v.trim();
              tg.gifId = "";      // a new picture is not the one already uploaded
              await this.plugin.saveSettings();
            }));
      }
      const box = a.createDiv({ cls: "oa-note" });
      box.createDiv({ cls: "oa-note-title", text: t("What it can and cannot do") });
      box.createDiv({ text: t("It searches, reads, creates and edits notes exactly as the panel does. It cannot delete: deleting waits for a key press at the keyboard, and over a chat there is nobody to press it — so it declines and says so.") });
      box.createDiv({ text: t("Voice messages are transcribed with your provider, the same way the panel hears you.") });
      box.createDiv({ text: t("Send /new in the chat to make it forget the conversation so far.") });
      box.createDiv({ text: t("Set it up on one computer only: Telegram gives each message to whoever asks first, so two would answer half each.") });
    });
  }

  /* ── interface ──────────────────────────────────────────── */

}
