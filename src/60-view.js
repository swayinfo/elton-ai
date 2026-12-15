/* ============================================================
 *  The panel — an arc-reactor HUD, not a chat log
 *
 *  The reactor IS the status display: its phase attribute drives
 *  every animation, and the core scales with microphone level so
 *  you can see it hearing you. Under it sit three lines — what it
 *  heard, what it answered, which note it is looking at.
 *
 *  Animation rule, learned the hard way: anything that breathes
 *  animates through transform and opacity only. Those go to the
 *  GPU untouched. Animating box-shadow, filter or inset here puts
 *  the lag straight back.
 * ========================================================== */

/**
 * Stop a button from taking focus off the text box.
 *
 * This is the whole reason sending a message on a phone did nothing. Tapping
 * the button blurs the textarea, the on-screen keyboard slides away, the bar
 * travels a hundred-odd pixels down the screen while the finger is still on
 * its way up — and the click lands on whatever moved into that spot, which is
 * never the send button. Refusing the focus change keeps the layout still for
 * the length of a tap.
 */
function keepFocus(el) {
  el.addEventListener("pointerdown", (e) => e.preventDefault());
  el.addEventListener("mousedown", (e) => e.preventDefault());
}

/**
 * «[[» in the message box: a short list of notes under the box, picked with
 * the arrows and Enter (or the mouse). The picked note goes in as [[Name]],
 * and on sending the assistant is told exactly which files are meant.
 */
class MentionSuggest {
  constructor(view, host) {
    this.view = view;
    this.host = host;
    this.el = host.createDiv({ cls: "oa-mention is-hidden" });
    // The list must not take the cursor away from the box it completes.
    this.el.addEventListener("mousedown", (e) => e.preventDefault());
    this.items = [];
    this.sel = 0;
    this.from = -1;
  }

  get open() { return !this.el.hasClass("is-hidden"); }

  hide() { this.el.addClass("is-hidden"); this.items = []; this.from = -1; }

  /** Re-read the text before the caret; show or hide the list. */
  update() {
    const i = this.view.input;
    if (!i) return this.hide();
    // «/» at the very start: the list of commands, as in Telegram.
    if (/^\/[^\s/]{0,40}$/.test(i.value)) return this.updateSlash(i.value.slice(1));
    this.mode = "note";
    // Most keystrokes are nowhere near a [[ — leave without touching the list.
    if (i.value.indexOf("[[") < 0) { if (this.from !== -1 || this.items.length) this.hide(); return; }
    const pos = i.selectionStart == null ? i.value.length : i.selectionStart;
    const m = /\[\[([^[\]\n|#]{0,80})$/.exec(i.value.slice(0, pos));
    if (!m) return this.hide();
    this.from = pos - m[1].length - 2;
    this.to = pos;
    const q = m[1].trim();
    const app = this.view.app;
    const vault = this.view.plugin.vault;
    const files = app.vault.getMarkdownFiles().filter((f) => vault.inScope(f.path));
    let list;
    if (!q) {
      list = files.sort((a, b) => b.stat.mtime - a.stat.mtime).slice(0, 8);
    } else {
      const fuzzy = obsidian.prepareFuzzySearch ? obsidian.prepareFuzzySearch(q) : null;
      const low = q.toLowerCase();
      const score = (f) => {
        if (fuzzy) { const r = fuzzy(f.basename) || fuzzy(f.path); return r ? r.score + (f.basename.toLowerCase().startsWith(low) ? 5 : 0) : null; }
        const b = f.basename.toLowerCase();
        return b.startsWith(low) ? 2 : b.includes(low) ? 1 : f.path.toLowerCase().includes(low) ? 0 : null;
      };
      list = files.map((f) => ({ f, s: score(f) })).filter((x) => x.s != null)
        .sort((a, b) => b.s - a.s || b.f.stat.mtime - a.f.stat.mtime).slice(0, 8).map((x) => x.f);
    }
    this.items = list;
    this.sel = 0;
    this.paint();
  }

  /** «/…»: commands and your scenarios, filtered by what follows the slash. */
  updateSlash(q) {
    this.mode = "slash";
    this.from = 0;
    const low = q.toLowerCase();
    const all = this.view.slashItems();
    this.items = !low ? all : all.filter((it) => it.keys.some((k) => k.toLowerCase().startsWith(low))
      || it.label.toLowerCase().includes(low));
    this.sel = 0;
    this.paint();
  }

  paint() {
    this.el.empty();
    const slash = this.mode === "slash";
    if (!this.items.length) {
      this.el.createDiv({ cls: "oa-mention-none", text: slash ? t("No such command") : t("No such note") });
    }
    this.items.forEach((f, n) => {
      const row = this.el.createDiv({ cls: "oa-mention-row" + (n === this.sel ? " is-on" : "") });
      row.createSpan({ cls: "oa-mention-name", text: slash ? f.label : f.basename });
      const dir = slash ? f.hint : (f.parent && f.parent.path !== "/" ? f.parent.path : "");
      if (dir) row.createSpan({ cls: "oa-mention-dir", text: dir });
      row.addEventListener("mouseenter", () => { this.sel = n; this.mark(); });
      row.addEventListener("click", () => this.pick(f));
    });
    // Just above the message box, whatever height the box has grown to.
    const bar = this.host.querySelector(".oa-chat-bar");
    const below = bar ? this.host.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 6 : 70;
    this.el.setCssStyles({ bottom: Math.max(0, Math.round(below)) + "px" });
    this.el.removeClass("is-hidden");
  }

  mark() {
    [...this.el.querySelectorAll(".oa-mention-row")].forEach((r, n) => r.toggleClass("is-on", n === this.sel));
    const on = this.el.querySelector(".oa-mention-row.is-on");
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest" });
  }

  /** Keys while the list is open. True when the key was ours. */
  onKey(e) {
    if (!this.open) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!this.items.length) return false;
      e.preventDefault();
      const n = this.items.length;
      this.sel = (this.sel + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
      this.mark();
      return true;
    }
    if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && this.items.length) {
      e.preventDefault();
      this.pick(this.items[this.sel]);
      return true;
    }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.hide(); return true; }
    return false;
  }

  pick(f) {
    const i = this.view.input;
    if (!i || this.from < 0) return this.hide();
    if (this.mode === "slash") {
      i.value = "";
      // Saved now, not in 400 ms: a new conversation redraws the panel and
      // would bring the half-typed «/…» back as the draft.
      this.view.afterInputChange();
      this.view.saveDraftNow();
      this.hide();
      f.run();
      return;
    }
    const app = this.view.app;
    const name = app.metadataCache.fileToLinktext ? app.metadataCache.fileToLinktext(f, "", true) : f.basename;
    const after = i.value.slice(this.to).replace(/^[^\s[\]]*\]\]/, "");
    const ins = "[[" + name + "]] ";
    i.value = i.value.slice(0, this.from) + ins + after;
    const at = this.from + ins.length;
    i.setSelectionRange(at, at);
    this.hide();
    i.focus();
    this.view.afterInputChange();
  }
}

/* The Elton AI mark: a wiki-link [[ ]] with a spark inside — your linked
   notes, and the assistant at work in them. 100×100, as addIcon wants it. */
const MARK_ID = "elton-ai";
const MARK_SVG = '<path d="M33 17H19v66h14M67 17h14v66H67" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>'
  + '<path d="M50 28L56.6 43.4L72 50L56.6 56.6L50 72L43.4 56.6L28 50L43.4 43.4Z" fill="currentColor"/>';

class AssistantView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf, plugin);
    this.plugin = plugin;
    this.messages = [];
    this.mode = "idle";        // idle | conversation
    this.phase = "idle";       // idle | listening | thinking | speaking | confirm
    this.talking = false;
    this.busy = false;
    this.interrupted = false;
    this.stopMonitor = null;
    this.agent = null;
    this.pressed = false;
    /* Which turn is the current one.
       Stopping used to be a boolean, and every new turn began by clearing it —
       so a turn that had been told to stop resumed the moment the next one
       started, and two voices talked over each other. A number cannot be
       cleared by whoever comes next: an old turn compares and gives up. */
    this._gen = 0;
  }

  /** End whatever is running and make anything still in flight give up. */
  stopTurn() {
    this._gen++;
    this.interrupted = true;
    if (this.agent) this.agent.cancel();
    this.plugin.speaker.stop();
    this.plugin.ambience.stop();
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return this.plugin.settings.assistantName || t("Assistant"); }
  getIcon() { return MARK_ID; }

  /** The cursor in the message box, so typing can start at once. */
  focusInput() {
    // On a phone the keyboard would cover the conversation the moment the
    // panel opens; there you tap the box when you mean to type.
    if (isMobile()) return;
    /* Twice: a closing command palette or the leaf being revealed can hand
       focus back to the note a moment after the first try. */
    const go = () => {
      const i = this.input;
      if (!i || !i.isConnected || i.offsetParent === null || document.activeElement === i) return;
      // Text being selected in the panel stays selected.
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && this.containerEl.contains(sel.anchorNode)) return;
      i.focus({ preventScroll: true });
    };
    window.setTimeout(go, 60);
    window.setTimeout(go, 250);
  }

  /**
   * Less clicking to start typing — the panel is a chat, and a chat is for
   * writing in:
   *  - the panel comes into view (Ctrl+R opens the sidebar, its tab is
   *    picked) → the cursor is already in the box;
   *  - a click on empty space in the panel → the box;
   *  - you clicked in the panel and just start typing → the letters go to
   *    the box, as in Telegram.
   * Never on a phone (the keyboard would cover the chat), never on startup,
   * never while text is selected, never over a button, link or field.
   */
  wireTypeAnywhere() {
    if (isMobile()) return;
    const el = this.containerEl;
    const busyTarget = (t) => !!(t && t.closest && t.closest(
      "button, a, input, textarea, select, label, summary, img, [contenteditable='true'], .oa-bubble, .clickable-icon, .menu, .oa-tray"));
    const selecting = () => { const s = window.getSelection(); return !!(s && !s.isCollapsed); };

    // Shown: the sidebar opened or this tab was picked. A size of zero is
    // how a collapsed sidebar or a background tab looks from inside.
    let shown = false;
    const ro = new ResizeObserver(() => {
      const now = el.offsetWidth > 0 && el.offsetHeight > 0;
      if (now && !shown && Date.now() - this._openedAt > 1500 && !el.contains(document.activeElement)) this.focusInput();
      shown = now;
    });
    ro.observe(el);
    this.register(() => ro.disconnect());

    this.registerDomEvent(el, "click", (e) => {
      if (e.button !== 0 || busyTarget(e.target) || selecting()) return;
      this.focusInput();
    });

    // Where the last press landed: typing goes to the box only when it was
    // in this panel and nothing else has the keyboard.
    let mine = false;
    this.registerDomEvent(document, "pointerdown", (e) => { mine = el.contains(e.target); }, true);
    this.registerDomEvent(document, "keydown", (e) => {
      if (!mine || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (typeof e.key !== "string" || e.key.length !== 1) return;
      const a = document.activeElement;
      const i = this.input;
      if (!i || !i.isConnected || i.offsetParent === null || a === i) return;
      if (a && a !== document.body && !el.contains(a)) return;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      if (e.key === " " && a && a.tagName === "BUTTON") return;
      // Focus now, inside keydown: the character then lands in the box.
      i.focus({ preventScroll: true });
    }, true);
  }

  async onOpen() {
    this.noteLimitWarningClosed = false;
    /* Clicking the panel's own tab in the sidebar should leave the cursor in
       the message box, as the ribbon button does. Not in the first moments
       after the panel opens: on startup that would pull focus out of the note
       Obsidian just restored. */
    this._openedAt = Date.now();
    /* A press inside the panel is someone selecting text to copy, or
       clicking a link — not a request for the message box. Taking focus
       then would drop the selection they are dragging out. */
    this._pressedAt = 0;
    this.registerDomEvent(this.containerEl, "pointerdown", () => { this._pressedAt = Date.now(); }, true);
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
      if (leaf !== this.leaf || Date.now() - this._openedAt < 1500) return;
      if (Date.now() - this._pressedAt < 1000) return;
      if (!this.containerEl.contains(document.activeElement)) this.focusInput();
    }));
    this.wireTypeAnywhere();
    /* The conversation survives a restart: what was said in the panel this
       morning is still there after lunch, and so is what the assistant did. */
    try {
      // The saved note holds the whole conversation; memory only its tail.
      const s = this.plugin.settings;
      const f = s.saveConversations && s.convPath ? this.app.vault.getAbstractFileByPath(s.convPath) : null;
      if (!this.messages.length && f instanceof TFile) {
        const conv = await this.plugin.conversations.load(f);
        if (conv && conv.messages.length) this.messages = conv.messages;
      }
      if (!this.messages.length && this.plugin.memory) {
        const turns = (await this.plugin.memory.turns("panel", "main")).slice(-10);
        for (const tr of turns) {
          if (tr.status !== "ok" || !tr.reply) continue;
          this.messages.push({ role: "user", content: tr.user }, { role: "assistant", content: tr.reply });
        }
      }
    } catch { /* an empty panel is fine */ }
    this.render();
    // The panel used to learn about a new note only when it was rebuilt, so
    // the chip kept naming a note that had been closed ten minutes ago —
    // and since the chip is the only sign of what "this note" means, the
    // assistant looked like it was reading the wrong thing.
    this.registerEvent(this.app.workspace.on("file-open", () => this.updateNoteChip()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.updateNoteChip()));
  }
  async onClose() {
    this.noteLimitWarningClosed = true;
    this.stopNoteLimitWarning?.();
    this.teardown();
  }

  /**
   * Whatever markdown is in front of the user right now.
   * `file-open` does not fire when you merely switch to a tab that is already
   * open, which is most of how people move around a vault.
   */
  syncActiveNote() {
    const f = this.app.workspace.getActiveFile();
    if (f instanceof TFile && f.extension === "md") this.plugin.lastNote = f;
    return this.plugin.lastNote;
  }

  /* ── layout ─────────────────────────────────────────────── */
  render() {
    if (this.plugin.settings.viewMode === "chat") this.renderChat();
    else this.renderReactor();
  }

  /** Voice-first: the reactor is the whole interface. */
  renderReactor() {
    this.stopNoteLimitWarning?.();
    const root = this.contentEl;
    root.empty();
    root.addClass("oa-host");

    const stage = root.createDiv({ cls: "oa-stage" });
    this.stage = stage;
    this.chat = null;

    /* top-right cluster: mode, voice toggle, settings */
    const bar = stage.createDiv({ cls: "oa-topbar" });
    this.addModeButton(bar);
    this.voiceBtn = bar.createEl("button", { cls: "oa-iconbtn" });
    this.voiceBtn.setAttr("aria-label", t("Voice replies"));
    this.syncVoiceBtn();
    this.voiceBtn.onclick = async () => {
      this.plugin.settings.voiceEnabled = !this.plugin.settings.voiceEnabled;
      await this.plugin.saveSettings();
      this.syncVoiceBtn();
      if (!this.plugin.settings.voiceEnabled) this.plugin.speaker.stop();
    };
    // Barge-in belongs here rather than three tabs deep in settings: it is the
    // switch you want the moment it misfires, and when it misfires the symptom
    // is an assistant that goes quiet — not something you would think to look
    // for under "Voice". Desktop only, because a phone cannot do it at all.
    if (!isMobile()) {
      this.bargeBtn = bar.createEl("button", { cls: "oa-iconbtn" });
      this.syncBargeBtn();
      this.bargeBtn.onclick = async () => {
        this.plugin.settings.allowInterrupt = !this.plugin.settings.allowInterrupt;
        await this.plugin.saveSettings();
        this.syncBargeBtn();
        // Takes effect on the next hands-free session, so say so rather than
        // leaving a switch that appears to do nothing.
        if (this.mode === "conversation") new Notice(t("Applies to the next conversation"));
      };
    }

    // Hands-free or hold-to-talk. This was a dropdown three folds deep in
    // settings, which is the wrong place for it: which one you want depends on
    // the room you are in, not on how you set the plugin up once.
    this.micModeBtn = bar.createEl("button", { cls: "oa-iconbtn" });
    this.syncMicModeBtn();
    this.micModeBtn.onclick = async () => {
      this.plugin.settings.micMode = this.plugin.settings.micMode === "push" ? "handsfree" : "push";
      await this.plugin.saveSettings();
      this.syncMicModeBtn();
      if (this.mode === "conversation") new Notice(t("Applies to the next conversation"));
    };

    const brain = bar.createEl("button", { cls: "oa-iconbtn" });
    brain.setAttr("aria-label", t("Index: search by meaning"));
    setIcon(brain, "brain");
    brain.onclick = () => this.plugin.openIndex();

    const gear = bar.createEl("button", { cls: "oa-iconbtn" });
    gear.setAttr("aria-label", t("Settings"));
    setIcon(gear, "settings");
    gear.onclick = () => this.plugin.openSettings();

    /* The instrument and everything it has to say, in one group. Laid out
       flat, every element on the stage was the same distance from every
       other, so the dial, the note you have open and the microphone all read
       as one undifferentiated column of things. */
    const hud = stage.createDiv({ cls: "oa-hud" });

    /* the reactor */
    const reactor = hud.createDiv({ cls: "oa-reactor" });
    this.reactor = reactor;
    reactor.dataset.phase = "idle";
    reactor.createDiv({ cls: "oa-ring r1" });
    reactor.createDiv({ cls: "oa-ring r2" });
    reactor.createDiv({ cls: "oa-ring r3" });
    reactor.createDiv({ cls: "oa-ticks" });
    reactor.createDiv({ cls: "oa-core" });
    reactor.setAttr("role", "button");
    reactor.setAttr("tabindex", "0");
    reactor.onclick = () => { unlockAudio(); this.onReactorClick(); };

    // The panel is never unloaded when you switch tabs, so these animations
    // would burn frames forever behind another view. Pause them off-screen.
    this._io = new IntersectionObserver(
      ([e]) => reactor.classList.toggle("oa-paused", !e.isIntersecting), { threshold: 0 });
    this._io.observe(reactor);
    this._onVis = () => reactor.classList.toggle("oa-paused-doc", document.hidden);
    document.addEventListener("visibilitychange", this._onVis);
    this._onVis();

    /* readouts */
    this.statusEl = hud.createDiv({ cls: "oa-status" });
    this.heardEl = hud.createDiv({ cls: "oa-heard" });
    this.noteEl = hud.createDiv({ cls: "oa-note-chip" });

    // One tap for the thing you ask for every day. Only while idle: mid-answer
    // they would be buttons that queue up work you cannot see.
    this.scenRow = stage.createDiv({ cls: "oa-scen-row" });
    this.paintScenarios();

    /* controls */
    const controls = stage.createDiv({ cls: "oa-controls" });

    // Confirmation lives in the HUD rather than a modal: a voice session
    // should not be interrupted by a dialog stealing the whole window.
    this.confirmRow = controls.createDiv({ cls: "oa-confirm-row" });
    this.yesBtn = this.confirmRow.createEl("button", { cls: "oa-cbtn yes", text: "✓" });
    this.noBtn = this.confirmRow.createEl("button", { cls: "oa-cbtn no", text: "✕" });

    this.micBtn = controls.createEl("button", { cls: "oa-mic" });
    // The tap is the only moment iOS will grant permission to make sound
    // later; spend it here, before anything async can lose it.
    this.micBtn.onclick = () => { unlockAudio(); this.toggleTalk(); };
    this.micBtn.addEventListener("pointerdown", () => { this.pressed = true; });
    this.micBtn.addEventListener("pointerup", () => { this.pressed = false; });
    this.micBtn.addEventListener("pointerleave", () => { this.pressed = false; });

    this.textRow = controls.createDiv({ cls: "oa-textrow" });
    this.input = this.textRow.createEl("input", { type: "text" });
    this.input.placeholder = t("or type…");
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); this.sendTyped(); }
    });
    const send = this.textRow.createEl("button", { cls: "oa-send" });
    setIcon(send, "arrow-up");
    send.setAttr("aria-label", t("Send"));
    keepFocus(send);
    send.onclick = () => this.sendTyped();

    /* The written answer, folded away at the bottom.
       It used to sit under the reactor and unfold in step with the speech,
       which still meant a wall of text in the middle of a panel whose point
       is that you are listening to it. Down here it is a closed drawer: the
       answer is on the record, and reading it is something you ask for. */
    const dock = stage.createDiv({ cls: "oa-reply-dock" });
    this.replyToggle = dock.createEl("button", { cls: "oa-reply-toggle" });
    this.replyToggle.onclick = () => {
      this._replyOpen = !this._replyOpen;
      this.paintReply();
    };
    this.replyEl = dock.createDiv({ cls: "oa-reply" });

    this.updateNoteChip();
    // Paint the readouts before showing them. Without this the toggle button
    // is built empty and never told to hide, which put a blank white box on
    // screen under the status line on every fresh panel.
    this.setReply("");
    this.setHeard("");
    this.setPhase("idle");
  }

  /**
   * The pinned scenarios, as chips under the reactor.
   *
   * Three at most, on one line. Six of them wrapped into a ragged two-row
   * block that was the busiest thing on a panel whose whole point is that it
   * is quiet; the rest are one tap away in the picker, which shows every
   * scenario with its trigger phrases and is a better list than chips anyway.
   */
  paintScenarios() {
    if (!this.scenRow) return;
    this.scenRow.empty();
    const all = pinnedScenarios(this.plugin.settings);
    for (const sc of all.slice(0, 3)) {
      const chip = this.scenRow.createEl("button", { cls: "oa-scen-chip" });
      chip.createSpan({ cls: "oa-scen-chip-emoji", text: sc.emoji || "✨" });
      chip.createSpan({ cls: "oa-scen-chip-name", text: sc.name || t("Custom scenario") });
      chip.setAttr("aria-label", sc.triggers ? t("Or just say: {0}", sc.triggers) : sc.name);
      chip.onclick = () => { unlockAudio(); this.runScenario(sc); };
    }
    if (all.length > 3) {
      const more = this.scenRow.createEl("button", { cls: "oa-scen-chip is-more" });
      setIcon(more, "more-horizontal");
      more.setAttr("aria-label", t("All scenarios"));
      more.onclick = () => new ScenarioPickerModal(this.app, this.plugin).open();
    }
  }

  /**
   * Answer about a passage the user highlighted.
   * What goes on screen is their own words, shortened; what goes to the model
   * is the full passage inside a brief.
   */
  async askAbout(selection, prompt) {
    if (this.busy) return;
    const shown = selection.length > 100 ? selection.slice(0, 100).trim() + "…" : selection;
    if (this.chat) this.chat.user(shown);
    else this.setHeard(shown);
    // `scenario` carries a ready-made brief and stops the trigger matcher from
    // reading the passage itself as a command — a highlighted "мысли" is text,
    // not a request.
    await this.turn(prompt, {
      speak: !this.chat && this.plugin.settings.voiceEnabled,
      scenario: { name: t("Selected text"), prompt },
    });
  }

  /** Run a scenario outright — from a chip, the palette or settings. */
  async runScenario(sc) {
    if (this.busy || !sc || !sc.prompt) return;
    const label = scenarioLabel(sc);
    if (this.chat) this.chat.user(label);
    else this.setHeard(label);
    await this.turn(sc.prompt, {
      speak: !this.chat && this.plugin.settings.voiceEnabled,
      scenario: sc,
    });
  }

  syncVoiceBtn() {
    if (!this.voiceBtn) return;
    setIcon(this.voiceBtn, this.plugin.settings.voiceEnabled ? "volume-2" : "volume-x");
  }

  /**
   * "Hold to talk" — hold WHAT?
   *
   * The old line said neither what to hold nor that a key would do, on a
   * screen whose only visible control is a round button that looks like stop.
   * So it names the button, and names the key combination too when one is set,
   * because that is the thing you actually want to be using.
   */
  holdHint() {
    const hk = this.plugin.settings.holdKey;
    return hk ? t("Hold the button below, or {0}", hotkeyLabel(hk))
      : t("Hold the button below to speak");
  }

  syncMicModeBtn() {
    if (!this.micModeBtn) return;
    const push = this.plugin.settings.micMode === "push";
    setIcon(this.micModeBtn, push ? "hand" : "mic");
    this.micModeBtn.toggleClass("is-on", push);
    const label = push ? t("Push to talk — hold the button while you speak.")
      : t("Hands-free — it listens until you go quiet.");
    // `aria-label` only. Obsidian draws its own tooltip from it, and the
    // browser draws a second one from `title` — so setting both stacks two
    // copies of the same sentence on top of each other.
    this.micModeBtn.setAttr("aria-label", label);
  }

  syncBargeBtn() {
    if (!this.bargeBtn) return;
    const on = this.plugin.settings.allowInterrupt;
    setIcon(this.bargeBtn, on ? "ear" : "ear-off");
    this.bargeBtn.toggleClass("is-on", !!on);
    // The label carries the warning, because the failure is not obvious: with
    // speakers rather than headphones it hears itself and stops mid-sentence.
    const label = on ? t("Listening while it speaks is on — headphones recommended")
      : t("Talk over it to interrupt: off. Click the reactor to stop it.");
    this.bargeBtn.setAttr("aria-label", label);
  }

  /** The reactor/chat switch, in both layouts' headers. */
  addModeButton(bar, cls = "oa-iconbtn") {
    const chat = this.plugin.settings.viewMode === "chat";
    const b = bar.createEl("button", { cls });
    setIcon(b, chat ? "audio-lines" : "message-square");
    b.setAttr("aria-label", chat ? t("Switch to voice") : t("Switch to text"));
    b.onclick = async () => {
      // Leaving voice mode must not leave a microphone open behind it.
      this.teardown();
      this.plugin.settings.viewMode = chat ? "reactor" : "chat";
      await this.plugin.saveSettings();
      this.render();
    };
    return b;
  }

  /* ── pictures ───────────────────────────────────────────── */

  async addPictures(files) {
    for (const f of files) {
      if (this.attachments.length >= PICTURES_PER_MESSAGE) { new Notice(t("Up to {0} pictures in one message", PICTURES_PER_MESSAGE)); break; }
      try { this.attachments.push(await preparePicture(f)); }
      catch (e) { new Notice(t("Could not read the picture: {0}", (e && e.message) || e)); }
    }
    this.paintTray();
    if (this.input) this.input.focus();
  }

  paintTray() {
    const tray = this.trayEl;
    if (!tray) return;
    tray.empty();
    tray.toggleClass("is-hidden", !this.attachments.length);
    this.attachments.forEach((a, i) => {
      const th = tray.createDiv({ cls: "oa-thumb" });
      th.createEl("img", { attr: { src: a.url, alt: "" } });
      const x = th.createEl("button", { cls: "oa-thumb-x", attr: { "aria-label": t("Remove") } });
      setIcon(x, "x");
      x.onclick = () => { URL.revokeObjectURL(a.url); this.attachments.splice(i, 1); this.paintTray(); };
    });
  }

  /* ── conversations ──────────────────────────────────────── */

  /** «+»: a clean page, and the next answer starts a new note. */
  async newConversation() {
    if (this.busy) { new Notice(t("Wait for the answer to finish first")); return; }
    this.messages = [];
    this.queued = [];
    this._sent = null;
    if (this.plugin.memory) await this.plugin.memory.forget("panel", "main");
    await this.plugin.forgetConversationNote();
    this.render();
  }

  /** An old conversation back in the chat, to read and carry on in the same note. */
  async loadConversation(file) {
    if (this.busy) { new Notice(t("Wait for the answer to finish first")); return false; }
    let conv = null;
    try { conv = await this.plugin.conversations.load(file); } catch { conv = null; }
    if (!conv || !conv.messages.length) { new Notice(t("This note does not look like a conversation.")); return false; }
    this.messages = conv.messages;
    /* The model's memory of the panel becomes that conversation, so «and
       what about the second one?» means what it meant back then. */
    const M = this.plugin.memory;
    if (M) {
      await M.forget("panel", "main");
      const pairs = [];
      for (let i = 0; i < conv.messages.length - 1; i++) {
        const a = conv.messages[i];
        const b = conv.messages[i + 1];
        if (a.role === "user" && b.role === "assistant") { pairs.push({ user: a.content, reply: b.content }); i++; }
      }
      for (const p of pairs.slice(-40)) await M.add("panel", "main", { user: p.user, reply: p.reply, did: [], status: "ok" });
    }
    const s = this.plugin.settings;
    s.convPath = file.path;
    s.convCreated = conv.meta.created || new Date(file.stat.ctime || file.stat.mtime).toISOString();
    await this.plugin.saveSettings();
    if (s.viewMode !== "chat") { s.viewMode = "chat"; await this.plugin.saveSettings(); }
    this.render();
    return true;
  }

  /** What «/» offers: the commands, then your scenarios. */
  slashItems() {
    const items = [
      { label: "/new", hint: t("New conversation"), keys: ["new", "новый", "туц"],
        run: async () => {
          if (this.busy) { new Notice(t("Wait for the answer to finish first")); return; }
          await this.newConversation(); this.focusInput();
        } },
      { label: "/history", hint: t("Conversations"), keys: ["history", "история", "рш"],
        run: () => { if (!this.histEl) this.openHistory(); } },
    ];
    for (const sc of (this.plugin.settings.scenarios || []).filter((x) => x && x.enabled && x.prompt)) {
      items.push({ label: scenarioLabel(sc), hint: t("Scenario"), keys: [sc.name || ""],
        run: () => { if (!this.busy) this.runScenario(sc); } });
    }
    return items;
  }

  openHistory() {
    if (this.histEl) { this.histEl.remove(); this.histEl = null; return; }
    if (!this.chatWrap) return;
    historyPanel(this, this.chatWrap);
  }

  /* ── text-first layout ──────────────────────────────────── */
  renderChat() {
    this.stopNoteLimitWarning?.();
    const root = this.contentEl;
    root.empty();
    root.addClass("oa-host");
    root.removeClass("oa-stage");
    this.stage = null;
    this.reactor = null;
    // The reactor's chips are gone with it; the chat grows its own in the
    // empty state, and a stale reference here would be styled into nothing.
    // Same for the answer drawer and the barge-in switch: root.empty() has
    // detached them, and writing to a detached node is a change nobody sees.
    this.scenRow = null;
    this.replyEl = null;
    this.replyToggle = null;
    this.bargeBtn = null;
    this.micModeBtn = null;

    const wrap = root.createDiv({ cls: "oa-chat" });
    this.chatWrap = wrap;
    this.histEl = null;

    const head = wrap.createDiv({ cls: "oa-chat-head" });
    /* The name, and under it which conversation this is — tapping it opens
       the list, the way a chat app's title does. */
    const ttl = clickable(head.createDiv({ cls: "oa-chat-ttl" }));
    const tt = ttl.createDiv({ cls: "oa-chat-title" });
    setIcon(tt.createSpan({ cls: "oa-mark" }), MARK_ID);
    tt.createSpan({ text: this.plugin.settings.assistantName || t("Assistant") });
    const firstU = splitEmbeds((this.messages.find((m) => m.role === "user") || {}).content || "");
    const firstQ = firstU.text || (firstU.paths.length ? "🖼 " + t("Picture") : "");
    ttl.createDiv({ cls: "oa-chat-sub", text: firstQ ? String(firstQ).replace(/\s+/g, " ").slice(0, 120) : t("New conversation") });
    ttl.setAttr("aria-label", t("Conversations"));
    ttl.onclick = () => this.openHistory();
    const btns = head.createDiv({ cls: "oa-chat-headbtns" });
    this.addModeButton(btns, "oa-icon-btn");
    const hist = btns.createEl("button", { cls: "oa-icon-btn" });
    setIcon(hist, "history");
    hist.setAttr("aria-label", t("Conversations"));
    hist.onclick = () => this.openHistory();
    const fresh = btns.createEl("button", { cls: "oa-icon-btn" });
    setIcon(fresh, "plus");
    fresh.setAttr("aria-label", t("New conversation"));
    fresh.onclick = () => this.newConversation();
    const brain = btns.createEl("button", { cls: "oa-icon-btn" });
    setIcon(brain, "brain");
    brain.setAttr("aria-label", t("Index: search by meaning"));
    brain.onclick = () => this.plugin.openIndex();
    const gear = btns.createEl("button", { cls: "oa-icon-btn" });
    setIcon(gear, "settings");
    gear.setAttr("aria-label", t("Settings"));
    gear.onclick = () => this.plugin.openSettings();

    this.chat = new ChatLog(this, wrap.createDiv({ cls: "oa-chat-log" }));

    // Replay the conversation so switching modes does not lose it.
    if (this.messages.length) {
      for (const m of this.messages) {
        if (m.role === "user") this.chat.user(m.content);
        else this.chat.assistant().content(m.content, null);
      }
    } else {
      this.chat.empty(this.plugin.canAnswer());
    }

    this.noteEl = wrap.createDiv({ cls: "oa-chat-note" });
    this.updateNoteChip();
    const noteLimitWarning = wrap.createDiv({ cls: "oa-chat-note-warning", attr: { role: "status" } });

    /* Pictures waiting to be sent, above the input — and three ways in:
       Ctrl+V, dropping a file on the panel, the paperclip. */
    this.attachments = this.attachments || [];
    this.trayEl = wrap.createDiv({ cls: "oa-tray is-hidden" });
    this.paintTray();
    wrap.addEventListener("dragover", (e) => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); wrap.addClass("is-drop"); }
    });
    wrap.addEventListener("dragleave", (e) => { if (e.target === wrap || !wrap.contains(e.relatedTarget)) wrap.removeClass("is-drop"); });
    wrap.addEventListener("drop", (e) => {
      wrap.removeClass("is-drop");
      const pics = picturesIn(e.dataTransfer && e.dataTransfer.files);
      if (!pics.length) return;
      e.preventDefault();
      this.addPictures(pics);
    });

    const bar = wrap.createDiv({ cls: "oa-chat-bar" });
    const clip = bar.createEl("button", { cls: "oa-chat-clip" });
    setIcon(clip, "paperclip");
    clip.setAttr("aria-label", t("Attach a picture or a screenshot"));
    const picker = bar.createEl("input", { type: "file", cls: "oa-hidden-file", attr: { accept: "image/*", multiple: "" } });
    picker.addEventListener("change", () => { this.addPictures(picturesIn(picker.files)); picker.value = ""; });
    clip.onclick = () => picker.click();
    this.input = bar.createEl("textarea", { cls: "oa-chat-input", attr: { rows: "1", placeholder: t("Message · / for commands") } });
    this.input.addEventListener("paste", (e) => {
      const items = [...((e.clipboardData && e.clipboardData.items) || [])];
      const pics = items.filter((it) => it.kind === "file" && /^image\//.test(it.type)).map((it) => it.getAsFile()).filter(Boolean);
      if (!pics.length) return;
      e.preventDefault();
      this.addPictures(pics);
    });
    // The box grows with the text. Where the engine can size a textarea to its
    // content (field-sizing), CSS does it and nothing runs per keystroke.
    // Otherwise it is measured — and measuring means collapsing the box first,
    // which re-lays out the whole conversation above it. On a long chat that
    // made typing stutter once the text got long, so it is skipped whenever
    // the answer cannot have changed: the box is already at its ceiling and
    // the text only got longer.
    const sizesItself = !!(window.CSS && CSS.supports && CSS.supports("field-sizing", "content"));
    if (sizesItself) this.input.addClass("is-self-sizing");
    let capped = false, lastLen = 0;
    const grow = () => {
      if (sizesItself) return;
      const el = this.input, len = el.value.length;
      if (capped && len >= lastLen) { lastLen = len; return; }
      el.setCssStyles({ height: "auto" });
      const h = el.scrollHeight;
      el.setCssStyles({ height: Math.min(160, h) + "px" });
      capped = h >= 160; lastLen = len;
    };
    this.grow = grow;
    this.mention = new MentionSuggest(this, wrap);
    // What you had half-typed is still there after closing the panel,
    // switching modes or restarting Obsidian.
    const draft = this.loadDraft();
    if (draft) { this.input.value = draft; window.setTimeout(grow, 0); }
    this.input.addEventListener("input", () => {
      grow(); this.saveDraftSoon(); this.mention.update();
      this.refreshNoteLimitWarning?.();
    });
    this.input.addEventListener("blur", () => window.setTimeout(() => { if (document.activeElement !== this.input) this.mention.hide(); }, 150));
    this.histPos = -1;
    this.input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (this.mention.onKey(e)) return;
      // Enter sends, Shift+Enter breaks the line — the convention everywhere
      // else people type into a conversation.
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); this.sendTyped(); return; }
      // Esc: back to the note, the cursor where it was. Ctrl+K brings you here.
      if (e.key === "Escape") { e.preventDefault(); this.backToNote(); return; }
      // ↑ in an empty box brings back what you sent, as in Telegram.
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (this.recall(e.key === "ArrowUp" ? 1 : -1)) e.preventDefault();
      }
    });

    // Dictation without leaving text mode: one utterance, straight into the box.
    this.dictateBtn = bar.createEl("button", { cls: "oa-chat-mic" });
    setIcon(this.dictateBtn, "mic");
    this.dictateBtn.setAttr("aria-label", t("Dictate"));
    keepFocus(this.dictateBtn);
    this.dictateBtn.onclick = () => { unlockAudio(); this.dictate(); };

    const send = bar.createEl("button", { cls: "oa-chat-send" });
    setIcon(send, "arrow-up");
    send.setAttr("aria-label", t("Send"));
    keepFocus(send);
    send.onclick = () => this.sendTyped();
    // Below the composer: in an empty conversation it takes half the height,
    // so the box sits in the middle instead of at the very bottom.
    wrap.createDiv({ cls: "oa-chat-spacer" });
    this.startNoteLimitWarning(noteLimitWarning);
  }

  /* ── the message box: draft, history, back to the note ──── */
  draftKey() { return "elton-ai-draft"; }

  loadDraft() {
    try { return String(this.app.loadLocalStorage(this.draftKey()) || ""); } catch { return ""; }
  }

  saveDraftSoon() {
    window.clearTimeout(this._draftT);
    this._draftT = window.setTimeout(() => this.saveDraftNow(), 400);
  }

  saveDraftNow() {
    window.clearTimeout(this._draftT);
    const v = this.input ? this.input.value : "";
    try { this.app.saveLocalStorage(this.draftKey(), v.trim() ? v : null); } catch { /* no storage */ }
  }

  /** After the text was changed from code: size, draft, list. */
  afterInputChange() {
    if (this.grow) this.grow();
    this.saveDraftSoon();
    this.refreshNoteLimitWarning?.();
  }

  /** What you typed and sent in this panel, oldest first. */
  sentLog() {
    if (!this._sent) {
      this._sent = this.messages.filter((m) => m.role === "user")
        .map((m) => splitEmbeds(m.content).text).filter((x) => x && x.length < 2000);
    }
    return this._sent;
  }

  remember(text) {
    const log = this.sentLog();
    if (log[log.length - 1] !== text) log.push(text);
    if (log.length > 50) log.splice(0, log.length - 50);
    this.histPos = -1;
  }

  /** ↑/↓: step through what was sent. False when the key should move the caret. */
  recall(dir) {
    const i = this.input;
    const log = this.sentLog();
    if (!i || !log.length) return false;
    const shown = this.histPos >= 0 ? log[log.length - 1 - this.histPos] : null;
    const browsing = shown != null && i.value === shown;
    if (!browsing) {
      if (i.value.trim()) return false;   // your own text: arrows move the caret
      this.histPos = -1;
    }
    const next = this.histPos + dir;
    if (next < -1 || next >= log.length) return browsing;
    this.histPos = next;
    i.value = next === -1 ? "" : log[log.length - 1 - next];
    const end = i.value.length;
    i.setSelectionRange(end, end);
    this.afterInputChange();
    return true;
  }

  /** Esc in the box: back to the note you were in. */
  backToNote() {
    const ws = this.app.workspace;
    const leaf = ws.getMostRecentLeaf ? ws.getMostRecentLeaf(ws.rootSplit) : null;
    if (!leaf) { this.input.blur(); return; }
    ws.setActiveLeaf(leaf, { focus: true });
    const ed = leaf.view && leaf.view.editor;
    if (ed && ed.focus) ed.focus();
  }

  /** The [[notes]] in a message, as files the assistant is told to read. */
  withMentions(text) {
    const names = [...String(text).matchAll(/\[\[([^[\]|#]+)(?:[#|][^[\]]*)?\]\]/g)].map((m) => m[1].trim());
    if (!names.length) return text;
    const mc = this.app.metadataCache;
    const paths = [];
    for (const n of names) {
      const f = mc.getFirstLinkpathDest(n, "");
      if (f && this.plugin.vault.inScope(f.path) && !paths.includes(f.path)) paths.push(f.path);
    }
    return paths.length ? text + "\n\n(" + t("The notes I mean: {0}", paths.join("; ")) + ")" : text;
  }

  /* ── an empty conversation: what to do with the note on screen ── */
  paintNoteActs() {
    const box = this.noteActs;
    if (!box || !box.isConnected) return;
    box.empty();
    const f = this.syncActiveNote();
    if (!f || !this.plugin.vault.inScope(f.path)) return;
    box.createDiv({ cls: "oa-note-acts-h", text: t("With the note «{0}»:", f.basename) });
    const row = box.createDiv({ cls: "oa-note-acts-row" });
    const link = "[[" + f.basename + "]]";
    const acts = [
      ["📝", t("In brief"), t("Briefly retell the note {0}", link)],
      ["🔗", t("Related"), t("Find notes related to {0} and say how they connect", link)],
      ["✨", t("What to improve"), t("What could be improved in the note {0}? Suggest, don't change anything yet", link)],
      ["✅", t("Next steps"), t("Turn the note {0} into a list of next steps", link)],
    ];
    for (const [emoji, label, ask] of acts) {
      const b = row.createEl("button", { cls: "oa-scen-chip" });
      b.createSpan({ cls: "oa-scen-chip-emoji", text: emoji });
      b.createSpan({ cls: "oa-scen-chip-name", text: label });
      b.onclick = () => { if (!this.input) return; this.input.value = ask; this.sendTyped(); };
    }
  }

  /* ── a message written while the answer is still coming ── */
  queueTyped(text) {
    const bubble = this.chat.user(text);
    bubble.addClass("is-queued");
    const mark = this.chat.el.createDiv({ cls: "oa-queued-mark", text: t("Will go after the answer") });
    (this.queued = this.queued || []).push({ text, bubble, mark });
    this.chat.scroll(true);
  }

  nextQueued() {
    if (this.busy || !this.queued || !this.queued.length) return;
    const q = this.queued.shift();
    // The conversation was redrawn or replaced: those bubbles are gone.
    if (!q.bubble.isConnected) { this.queued = []; return; }
    q.bubble.removeClass("is-queued");
    q.mark.remove();
    const sent = this.withMentions(q.text);
    window.setTimeout(() => this.turn(sent, { speak: false, record: sent !== q.text ? q.text : null }), 0);
  }

  /** Record one phrase and drop the transcript into the input box. */
  async dictate() {
    // Lower the flag rather than killing the recorder: the recording loop
    // watches this flag and closes down cleanly, keeping what you said.
    // Stopping the recorder from outside left that loop spinning on a
    // microphone that was already gone, and the transcript never arrived.
    if (this.dictating) { this.dictating = false; return; }
    if (!this.plugin.ai.hasCloud()) {
      new Notice(t("A local model can't transcribe speech or speak. Point this at a cloud key and voice keeps working while text stays local."), 8000);
      return;
    }
    this.dictating = true;
    this.dictateBtn.addClass("is-live");
    setIcon(this.dictateBtn, "square");
    this.dictateBtn.setAttr("aria-label", t("Stop dictating"));
    try {
      const { blob, format, hadSpeech } = await this.plugin.recorder.record({
        // Open until you close it. It used to stop itself on the first pause,
        // which is the moment you are working out how to say the next part.
        holdOpen: true,
        maxMs: 300000,
        getStop: () => !this.dictating,
      });
      if (hadSpeech) {
        const text = await this.plugin.ai.transcribe(await blobToBase64(blob), format);
        if (text) {
          this.input.value = this.input.value ? this.input.value + " " + text : text;
          this.input.dispatchEvent(new Event("input"));
          this.input.focus();
        }
      }
    } catch (e) {
      new Notice(t("Microphone unavailable: {0}", e.message));
    } finally {
      this.dictating = false;
      if (this.dictateBtn) {
        this.dictateBtn.removeClass("is-live");
        setIcon(this.dictateBtn, "mic");
        this.dictateBtn.setAttr("aria-label", t("Dictate"));
      }
    }
  }

  /**
   * Speak a specific answer on demand, from the chat's play button.
   * The button becomes the stop control while it runs — otherwise there is
   * no way to shut it up short of switching modes.
   */
  async speakText(text, btn) {
    if (this.reading) {
      this.interrupted = true;
      this.plugin.speaker.stop();
      return;
    }
    this.reading = true;
    this.interrupted = false;
    if (btn) { btn.addClass("is-playing"); setIcon(btn, "square"); btn.createSpan({ text: t("Stop") }); }
    try {
      await this.plugin.speaker.sayAll(speechChunks(text), { shouldStop: () => this.interrupted });
    } finally {
      this.reading = false;
      if (btn) {
        btn.removeClass("is-playing");
        setIcon(btn, "volume-2");
        btn.createSpan({ text: t("Read aloud") });
      }
    }
  }

  updateNoteChip() {
    if (!this.noteEl) return;
    const f = this.syncActiveNote();
    this.noteEl.empty();
    const known = f && this.plugin.vault.inScope(f.path);
    this.noteEl.createSpan({ text: known ? "📂 " + t("On screen: {0}", f.basename) : t("No note in front of you") });

    // The manual way out of every case the events miss — a note edited in a
    // popout window, one opened before the panel was, a sync landing changes
    // underneath. One button beats explaining when the automatic one works.
    const refresh = this.noteEl.createEl("button", { cls: "oa-note-refresh" });
    setIcon(refresh, "refresh-cw");
    refresh.setAttr("aria-label", t("Re-read the note on screen"));
    refresh.onclick = () => {
      const now = this.syncActiveNote();
      this.updateNoteChip();
      this.refreshNoteLimitWarning?.(true);
      new Notice(now ? t("Now reading: {0}", now.basename) : t("No note in front of you"));
    };
    this.noteEl.toggleClass("is-hidden", false);
    this.paintNoteActs();
    this.refreshNoteLimitWarning?.();
  }

  startNoteLimitWarning(box) {
    if (this.noteLimitWarningClosed) return;
    const { vault, metadataCache } = this.app;
    const snapshot = () => {
      const { settings: s, lastNote } = this.plugin;
      return [
        this.input.value, lastNote, lastNote?.path, this.messages, LANG, s.viewMode,
        s.canRead, s.scopeMode, s.scopeFolders, s.privateFolders,
        s.contextNote, s.contextNoteLimit, s.openNoteLimit, s.readNoteLimit,
      ];
    };
    const matches = (a, b) => a?.length === b.length && a.every((value, i) => value === b[i]);
    let pending, timer, targetsTimer;
    const refresh = (force = false, checkTargets = false) => {
      const inputs = snapshot();
      const sameInputs = matches(pending?.inputs, inputs);
      if (sameInputs && !force && !checkTargets) return;
      let notes = [];
      try { notes = this.noteLimitWarningNotes(); }
      catch { /* A resolution error leaves the warning empty. */ }
      const targets = notes.flatMap(({ file, role }) => [file, file.path, role]);
      if (sameInputs && !force && matches(pending.targets, targets)) return;
      const now = { inputs, targets };
      pending = now;
      const isCurrent = () => {
        // A queued file event can change which notes this result describes.
        if (targetsTimer != null) refreshTargets();
        if (pending !== now) return false;
        if (matches(inputs, snapshot())) return true;
        pending = null;
        return false;
      };
      box.empty();
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        if (!isCurrent()) return;
        let lines;
        try {
          lines = await this.noteLimitWarnings(notes);
        } catch { lines = []; }
        if (!isCurrent()) return;
        for (const text of lines) box.createDiv({ text });
      }, 75);
    };
    const refreshTargets = () => {
      window.clearTimeout(targetsTimer);
      targetsTimer = null;
      refresh(false, true);
    };
    const targetsChanged = () => {
      if (targetsTimer == null) targetsTimer = window.setTimeout(refreshTargets, 75);
    };
    const vaultRefs = ["create", "delete", "rename"].map((event) => vault.on(event, targetsChanged));
    vaultRefs.push(vault.on("modify", (file) => {
      if (pending?.targets.includes(file.path)) refresh(true);
    }));
    const resolved = metadataCache.on("resolved", targetsChanged);
    // Settings and programmatic draft resets can change without an input event.
    const observer = window.setInterval(refresh, 200);
    this.refreshNoteLimitWarning = refresh;
    this.stopNoteLimitWarning = () => {
      pending = null;
      window.clearTimeout(timer);
      window.clearTimeout(targetsTimer);
      targetsTimer = null;
      window.clearInterval(observer);
      for (const ref of vaultRefs) vault.offref(ref);
      metadataCache.offref(resolved);
      box.empty();
      this.refreshNoteLimitWarning = this.stopNoteLimitWarning = null;
    };
    refresh();
  }

  noteLimitWarningNotes() {
    const { settings: s, vault: bridge, lastNote } = this.plugin;
    if (!s.canRead || s.viewMode !== "chat") return [];
    const { vault, metadataCache } = this.app;
    const notes = [];
    const add = (file, role, limit, strip = false) => {
      if (file?.extension === "md" && bridge.inScope(file.path)) notes.push({ file, role, limit, strip });
    };
    if (s.contextNote) add(bridge.resolve(s.contextNote), t("Permanent context"), s.contextNoteLimit, true);
    if (lastNote) add(vault.getAbstractFileByPath(lastNote.path), t("Open note"), s.openNoteLimit);

    // Match withMentions: same link syntax, vault-relative resolution, one entry per path.
    const linked = new Set();
    for (const [, name] of this.input.value.matchAll(/\[\[([^[\]|#]+)(?:[#|][^[\]]*)?\]\]/g)) {
      const file = metadataCache.getFirstLinkpathDest(name.trim(), "");
      if (!file || linked.has(file.path)) continue;
      linked.add(file.path);
      add(file, t("Linked note"), s.readNoteLimit);
    }
    return notes;
  }

  async noteLimitWarnings(notes) {
    const { vault } = this.app;
    const threshold = this.plugin.settings.contextNoteLimit;
    const reads = new Map();
    const sizes = await Promise.all(notes.map(async ({ file, role, limit, strip }) => {
      if (!reads.has(file.path)) reads.set(file.path, vault.cachedRead(file));
      const raw = await reads.get(file.path);
      const text = strip ? stripMarkdown(raw) : raw;
      const { body, clipped } = limitNoteText(text, limit);
      const used = Array.from(body).length;
      return { role, name: file.basename, limit, size: clipped ? Array.from(text).length : used, used, clipped };
    }));
    const lines = [];
    let total = 0;
    for (const { role, name, limit, size, used, clipped } of sizes) {
      total += used;
      if (clipped) lines.push(t("{0} «{3}» exceeds its limit ({1} characters, limit {2}).", role, size, limit, name));
    }
    if (total > threshold) lines.push(t("Notes together exceed the threshold ({0} characters after individual limits, threshold {1}).", total, threshold));
    return lines;
  }

  /** Every visible change to what the assistant is doing routes through here. */
  setPhase(phase, label) {
    this.phase = phase;
    if (!this.stage) return;   // chat mode has no reactor to drive
    if (this.reactor) this.reactor.dataset.phase = phase === "confirm" ? "thinking" : phase;
    const DEFAULT = {
      idle: this.plugin.canAnswer() ? t("At your service") : t("Set up the plugin first"),
      listening: t("Listening…"),
      thinking: t("Thinking…"),
      // Says how to stop it, because with barge-in off there is no other way
      // to and nothing on screen would ever have told you.
      speaking: t("Answering… click to stop"),
      confirm: t("Waiting for your confirmation"),
    };
    if (this.statusEl) this.statusEl.setText(label != null ? label : (DEFAULT[phase] || ""));

    const live = this.mode === "conversation";
    // In push-to-talk the button is the thing you hold, so it stays a
    // microphone: a stop square on a button whose whole job is "hold me" is
    // the reason nobody could tell what to hold.
    const push = this.plugin.settings.micMode === "push";
    if (this.micBtn) {
      setIcon(this.micBtn, live && !push ? "square" : "mic");
      this.micBtn.classList.toggle("is-live", live);
      this.micBtn.classList.toggle("is-hold", live && push);
      this.micBtn.setAttr("aria-label", live
        ? (push ? t("Hold to speak") : t("Stop talking"))
        : t("Start talking"));
    }
    const confirming = phase === "confirm";
    if (this.confirmRow) this.confirmRow.toggleClass("is-open", !!confirming);
    if (this.micBtn) this.micBtn.style.display = confirming ? "none" : "flex";
    // The text box is for when you are not in a voice session; hiding it
    // during one keeps the HUD from looking like a chat window.
    if (this.textRow) this.textRow.style.display = (this.mode === "idle" && !confirming) ? "flex" : "none";
    if (this.scenRow) this.scenRow.toggleClass("is-hidden", !(phase === "idle" && !this.busy));
  }

  setHeard(s) { if (this.heardEl) this.heardEl.setText(s ? `«${s}»` : ""); }

  /**
   * Hold the answer, show as much of it as the user asked for.
   * `spoken` is what the voice has actually reached — with the setting on,
   * the text unfolds in step with the speech rather than all at once.
   */
  setReply(full, spoken) {
    this._replyFull = full || "";
    this._replySpoken = spoken !== undefined ? spoken : (full || "");
    if (!full) this._replyOpen = false;
    this.paintReply();
  }

  paintReply() {
    if (!this.replyEl || !this.replyToggle) return;
    const has = !!this._replyFull;
    // Two states now, not three. With the setting on the text keeps pace with
    // the voice, the way it always did. With it off — the default — there is
    // no text at all until it is asked for: an answer you can read while it is
    // being read to you is an answer you end up taking in twice.
    const always = this.plugin.settings.showReplyText;

    const showToggle = has && !always;
    this.replyToggle.toggleClass("is-hidden", !showToggle);
    // Emptying it as well as hiding it, so a stale label can never flash
    // through on the next render before paintReply runs.
    this.replyToggle.setText(showToggle ? (this._replyOpen ? t("Hide answer") : t("Show answer")) : "");
    this.replyEl.setText(always ? this._replySpoken : (this._replyOpen ? this._replyFull : ""));
  }

  /** Clicking the reactor starts a conversation, or cuts off a long answer. */
  onReactorClick() {
    // Interrupting means the turn is over, not that this sentence is. Stopping
    // only the voice left the agent running: the panel stayed busy for the
    // rest of an answer nobody was listening to, and the click read as having
    // done nothing.
    if (this.phase === "speaking" || this.phase === "thinking") {
      this.stopTurn();
      this.busy = false;
      this.setPhase(this.mode === "conversation" ? "listening" : "idle");
      return;
    }
    if (this.mode === "idle") this.toggleTalk();
  }

  /* ── confirmation, in the HUD, from the keyboard ───────── */
  askConfirm({ title, body, note, danger }) {
    this.plugin.speaker.stop();

    // Chat mode has no HUD to take over, so the question becomes a card in
    // the conversation — still answered with Enter or Esc.
    let card = null, yes, no;
    if (this.chat) {
      card = this.chat.el.createDiv({ cls: "oa-ask" + (danger ? " is-danger" : "") });
      card.createDiv({ cls: "oa-ask-title", text: title });
      card.createDiv({ cls: "oa-ask-body", text: body });
      if (note) card.createDiv({ cls: "oa-ask-note", text: note });
      card.createDiv({ cls: "oa-ask-keys",
        text: danger ? t("Press Enter to delete, Esc to keep it.") : t("Press Enter to apply, Esc to cancel.") });
      const row = card.createDiv({ cls: "oa-ask-row" });
      no = row.createEl("button", { text: t("Cancel") });
      yes = row.createEl("button", { cls: danger ? "mod-warning oa-danger" : "mod-cta", text: danger ? t("Delete") : t("Save") });
      this.chat.scroll(true);
    } else {
      this.setPhase("confirm", title);
      this.setReply(body);
      this.confirmRow.classList.toggle("is-danger", !!danger);
      yes = this.yesBtn;
      no = this.noBtn;
    }

    return new Promise((resolve) => {
      const done = (answer) => {
        document.removeEventListener("keydown", onKey, true);
        yes.onclick = null;
        no.onclick = null;
        if (card) {
          card.addClass("is-answered");
          card.createDiv({ cls: "oa-ask-verdict", text: answer ? t("Confirmed") : t("Kept") });
        } else {
          this.setReply(answer ? "" : t("Cancelled"));
        }
        resolve(answer);
      };
      const onKey = (e) => {
        if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(true); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
      };
      // Capture phase: the panel may not hold focus during a hands-free
      // session, and this key press must not reach the editor underneath.
      document.addEventListener("keydown", onKey, true);
      yes.onclick = () => done(true);
      no.onclick = () => done(false);
    });
  }

  /* ── turns ──────────────────────────────────────────────── */
  async sendTyped() {
    const text = this.input.value.trim();
    const pics = this.attachments || [];
    if (this.mention) this.mention.hide();
    /* «/new» starts a clean conversation, like the + button and like /new
       in the Telegram bot. «/туц» is the same keys on the Russian layout. */
    if (!pics.length && /^\/(history|история|рштщ|рш)$/i.test(text)) {
      this.input.value = ""; this.afterInputChange(); this.saveDraftNow();
      if (!this.histEl) this.openHistory();
      return;
    }
    if (!pics.length && /^\/(new|новый|туц)$/i.test(text)) {
      if (this.busy) { new Notice(t("Wait for the answer to finish first")); return; }
      this.input.value = "";
      this.afterInputChange();
      this.saveDraftNow();
      await this.newConversation();
      this.focusInput();
      return;
    }
    // Written while the answer is still coming: it waits its turn, shown.
    if (this.busy && this.chat && text && !pics.length) {
      this.input.value = "";
      this.input.setCssStyles({ height: "auto" });
      this.saveDraftNow();
      this.remember(text);
      this.queueTyped(text);
      return;
    }
    if ((!text && !pics.length) || this.busy) return;
    this.input.value = "";
    this.input.setCssStyles({ height: "auto" });
    this.saveDraftNow();
    if (text) this.remember(text);
    if (pics.length) {
      this.attachments = [];
      this.paintTray();
      // Kept in the vault only when conversations are: that is what makes
      // them come back with the conversation, and nobody asked otherwise.
      const saved = [];
      if (this.plugin.settings.saveConversations) {
        for (const p of pics) { try { saved.push(await savePictureToVault(this.plugin, p)); } catch { saved.push(null); } }
      }
      const record = [saved.filter(Boolean).map((x) => `![[${x}]]`).join(" "), text].filter(Boolean).join("\n") || text;
      if (this.chat) this.chat.user(text, pics.map((p) => p.url));
      else this.setHeard(text || "🖼");
      await this.turn(text, { speak: false, pictures: pics, saved, record });
      return;
    }
    if (this.chat) this.chat.user(text);
    else this.setHeard(text);
    // Typing means you are reading, so chat mode stays quiet unless you
    // press play on an answer.
    const sent = this.withMentions(text);
    await this.turn(sent, { speak: !this.chat && this.plugin.settings.voiceEnabled, record: sent !== text ? text : null });
  }

  async turn(userText, opts) {
    try { return await this.runTurn(userText, opts); }
    finally { this.nextQueued(); }
  }

  async runTurn(userText, { speak, scenario = null, pictures = null, saved = [], record = null }) {
    if (!this.plugin.canAnswer()) {
      new Notice(t("Set up the plugin first"));
      this.plugin.openSettings();
      return;
    }
    this.busy = true;
    // This turn's number. Everything below checks it before it speaks, so a
    // turn that was stopped stays stopped even after this one has cleared the
    // flags — which is how two answers ended up talking at once.
    const gen = ++this._gen;
    this.interrupted = false;

    // A scenario turns the two words you said into the brief they stand for.
    // Recognised here rather than by the model: it costs nothing and it means
    // the answer starts on the phrase, not after a round trip about it.
    const hit = scenario ? { scenario, rest: "" }
      : pictures ? null : matchScenario(userText, this.plugin.settings.scenarios);
    let sent = hit ? scenarioPrompt(hit.scenario, hit.rest) : userText;

    // Both layouts run the same agent; they differ only in where progress
    // and the answer are shown.
    const inChat = !!this.chat;
    const slot = inChat ? this.chat.assistant() : null;
    if (inChat) { if (hit) slot.status(t("Scenario: {0}", scenarioLabel(hit.scenario))); }
    else {
      this.setReply("");
      this.setPhase("thinking", hit ? t("Scenario: {0}", scenarioLabel(hit.scenario)) : null);
    }

    /* Claude Code and Codex see pictures themselves: the picture goes in with
       the question, no key needed. An API model is shown a description made
       by a vision model first. */
    const direct = pictures && pictures.length && engineOf(this.plugin.settings);
    if (direct) sent = picturesDirectBrief(pictures.length, saved || [], userText);
    // Pictures are looked at first; the assistant answers from what was seen.
    if (pictures && pictures.length && !direct) {
      if (inChat) slot.status(pictures.length > 1 ? t("Looking at the pictures…") : t("Looking at the picture…"));
      const seen = [];
      try {
        for (const p of pictures) seen.push(await this.plugin.ai.describePhoto(p.base64, p.mime, userText));
      } catch (e) {
        const why = String((e && e.message) || e);
        const msg = why === "no-cloud" ? t("A local model cannot see pictures — a cloud key is needed.") : t("Could not look at the picture: {0}", why);
        if (inChat) slot.failed(msg); else this.setPhase("idle", msg);
        this.busy = false;
        return;
      }
      sent = picturesBrief(seen, saved || [], userText);
    }

    // Fill the wait with something. Only while speaking is expected — in a
    // silent text session a hum out of nowhere would be baffling.
    const willSpeak = speak && this.plugin.settings.voiceEnabled;
    if (willSpeak && this.plugin.settings.waitingSound) this.plugin.ambience.start(this.plugin.settings.waitingVolume);

    // Note where the balance stood before anything is spent.
    // Not awaited: it reads the balance in the background and closeTurn picks
    // it up. Waiting here put half a second of silence before every answer.
    if (this.plugin.spend) this.plugin.spend.openTurn();

    this.agent = makeAgent(this.plugin);
    // A long answer is fetched in rounds, and each round costs tens of seconds.
    // Speaking the finished part while the rest is still coming keeps the first
    // word where it was before answers were allowed to run long.
    const streaming = willSpeak && !inChat;
    const queue = streaming ? new SegmentQueue() : null;
    let reply = null;
    try {
      // The history comes from memory, where each answer carries the line
      // saying which notes it changed — the panel's own copy does not.
      const past = this.plugin.memory ? await this.plugin.memory.messages("panel", "main") : this.messages.slice(-20);
      const recall = this.plugin.memory ? await this.plugin.memory.recallNote("panel", "main") : "";
      const running = this.agent.run(past, recall + sent, {
        images: direct ? pictures : null,
        screen: inChat && !willSpeak,
        onEvent: (ev) => {
          if (ev.kind !== "action") return;
          if (inChat) slot.status(ev.text);
          else this.setPhase("thinking", ev.text);
        },
        confirm: (opts) => this.askConfirm(opts),
        onSegment: queue ? (part) => queue.push(part) : null,
        // Only in text mode. In the reactor the answer is spoken, and text
        // racing ahead of the voice is the thing that was deliberately fixed.
        onDelta: inChat ? (_piece, whole) => slot.draft(whole) : null,
      });
      if (queue) {
        // However the run ends — answer, cancel or throw — the speaker must be
        // let go, or it waits on a queue nobody will ever push to again.
        running.then(() => queue.close(), () => queue.close());
        await this.speakStream(queue, gen);
      }
      reply = await running;
    } catch (e) {
      console.error("[Elton AI]", e);
      this.plugin.ambience.stop();
      const empty = this.plugin.settings.provider === "obsimind" && /Баланс пуст|balance is empty/i.test(String(e && e.message));
      const msg = empty
        ? t("The balance is empty. Top it up or take Unlimited: Settings → Elton AI → Home.")
        : t("Something went wrong: {0}", e.message);
      if (inChat) slot.failed(msg); else this.setPhase("idle", msg);
      this.busy = false;
      return;
    }

    if (reply == null) {
      this.plugin.ambience.stop();
      if (inChat) slot.failed(t("Cancelled")); else this.setPhase("idle");
      this.busy = false;
      return;
    }

    // The expanded brief goes into the history, not the phrase that triggered
    // it: a follow-up question needs to see what was actually asked.
    // With pictures the bubble and the saved note show the picture and the
    // words, not the description written for the model.
    this.messages.push({ role: "user", content: record || sent });
    this.messages.push({ role: "assistant", content: reply });
    if (this.plugin.memory) {
      this.plugin.memory.add("panel", "main", { user: sent, reply, did: this.agent.didList(), status: "ok" });
    }
    // The whole conversation stays: it is what the saved note is written
    // from. Cutting it to twenty here is how long chats lost their start.

    // Close the books before the answer is drawn, so the cost line is part of
    // it rather than something that appears underneath a second later.
    let costLine = "";
    if (this.plugin.spend) {
      const spent = await this.plugin.spend.closeTurn();
      if (this.plugin.settings.showCost) costLine = this.plugin.spend.line(spent);
      // Unlimited, but a model it does not cover: say so under the answer —
      // once a session, the cost line keeps counting after that.
      const paid = this.plugin.spend.paidOnUnlim(spent);
      if (paid && !this._paidHintShown) { this._paidHint = paid; this._paidHintShown = true; }
    }

    if (inChat) {
      await slot.content(reply, this.agent.shownSources(), costLine, this.agent.changes || []);
    } else if (!streaming) {
      this.setReply(stripMarkdown(reply));
    }

    // When streaming, speakStream has already said it all.
    if (speak && !streaming) await this.speak(reply, gen);
    else if (!speak) this.plugin.ambience.stop();
    if (!inChat) this.setPhase(this.mode === "conversation" ? "listening" : "idle");
    this.busy = false;
    if (this.plugin.settings.saveConversations) this.plugin.saveConversation(this.messages);
  }

  /**
   * Speak an answer that is still being written. Each segment is read aloud as
   * soon as it settles, so the wait for the rest happens behind the voice
   * rather than in front of it.
   */
  async speakStream(queue, gen) {
    // No "interrupted = false" here any more: this line is where a turn that
    // had been stopped came back to life, because the NEXT turn ran it.
    const stale = () => this.interrupted || (gen !== undefined && gen !== this._gen);
    if (stale()) return;
    this.setPhase("speaking");
    const fill = this.plugin.settings.waitingSound;
    let full = "";
    let said = "";

    for await (const segment of queue) {
      if (stale()) break;
      const text = stripMarkdown(segment);
      if (!text) continue;
      full = full ? full + " " + text : text;
      this.setReply(full, said);

      const out = await this.plugin.speaker.sayAll(speechChunks(text), {
        shouldStop: stale,
        onFirstSound: () => this.plugin.ambience.stop(),
        onChunk: (part) => {
          said = said ? said + " " + part : part;
          this.setReply(full, said);
        },
        onWaiting: () => { if (fill && !stale()) this.plugin.ambience.start(this.plugin.settings.waitingVolume * 0.5); },
        onSpeaking: () => this.plugin.ambience.stop(),
      });
      if (out && out.mute) this.revealUnspoken();
    }

    this.plugin.ambience.stop();
    // Interrupted or finished, the written answer can now stand in full.
    this.setReply(full, full);
  }

  /**
   * The voice produced nothing, so put the answer on screen.
   *
   * The panel hides the text because the voice is carrying it. When the voice
   * carries nothing, that arrangement leaves an answer that arrived, cost
   * money and is visible nowhere — which is exactly what a mute assistant
   * looked like from the outside for a week.
   */
  revealUnspoken() {
    if (this.plugin.settings.showReplyText) return;
    this._replyOpen = true;
    this.paintReply();
  }

  async speak(raw, gen) {
    const stale = () => this.interrupted || (gen !== undefined && gen !== this._gen);
    if (stale()) return;
    this.setPhase("speaking");
    const fill = this.plugin.settings.waitingSound;
    // The reactor shows plain text, not rendered markdown, so "**Про идею:**"
    // would be read out and printed with its asterisks. Strip once, and the
    // screen then matches what is actually being said.
    const text = stripMarkdown(raw);
    let said = "";
    const out = await this.plugin.speaker.sayAll(speechChunks(text), {
      shouldStop: stale,
      onFirstSound: () => this.plugin.ambience.stop(),
      onChunk: (part) => {
        said = said ? said + " " + part : part;
        this.setReply(text, said);
      },
      // Mid-answer the next fragment can still be in flight. Carrying the
      // waiting sound across the gap keeps it sounding like one continuous
      // reply instead of a stall.
      onWaiting: () => { if (fill && !stale()) this.plugin.ambience.start(this.plugin.settings.waitingVolume * 0.5); },
      onSpeaking: () => this.plugin.ambience.stop(),
    });
    this.plugin.ambience.stop();
    // Once it has finished talking there is nothing left to spoil, so the
    // whole answer can stand — including the part cut off by an interruption.
    this.setReply(text, text);
    if (out && out.mute) this.revealUnspoken();
  }

  /* ── hold-a-key-and-talk, from anywhere in Obsidian ──────── */

  /**
   * Start recording because a key went down somewhere in the app.
   *
   * Deliberately not part of the hands-free loop: that one listens, answers,
   * then listens again, and a key you hold has no business starting a session
   * that outlives it. One press, one utterance, one answer.
   */
  async startHold() {
    if (this._holding || this.busy || this.mode === "conversation") return;
    if (!this.plugin.ai.hasCloud()) {
      new Notice(t("A local model can't transcribe speech or speak. Point this at a cloud key and voice keeps working while text stays local."), 8000);
      return;
    }
    this._holding = true;
    unlockAudio();
    // Anything it is still saying is over: you pressed the key to talk to it.
    this.stopTurn();
    this.setPhase("listening", t("Speaking… let go when you're done"));
    try {
      const { blob, format, hadSpeech } = await this.plugin.recorder.record({
        holdOpen: true,
        maxMs: 120000,
        getStop: () => !this._holding,
        onLevel: (lv) => this.reactor && this.reactor.setCssProps({ "--lvl": String(Math.min(1, lv / 45)) }),
      });
      if (this.reactor) this.reactor.setCssProps({ "--lvl": "0" });
      if (!hadSpeech) { this.setPhase("idle"); return; }
      this.setPhase("thinking");
      const text = await this.plugin.ai.transcribe(await blobToBase64(blob), format);
      if (!text || text.length < 2) { this.setPhase("idle", t("Didn't catch that")); return; }
      if (this.chat) this.chat.user(text); else this.setHeard(text);
      await this.turn(text, { speak: !this.chat && this.plugin.settings.voiceEnabled });
      if (!this.chat) this.setPhase("idle");
    } catch (e) {
      new Notice(t("Microphone unavailable: {0}", e.message));
      this.setPhase("idle");
    } finally {
      this._holding = false;
    }
  }

  /** The key came back up — close the microphone and let the turn run. */
  stopHold() { this._holding = false; }

  /* ── hands-free session ─────────────────────────────────── */
  async toggleTalk() {
    if (this.mode === "conversation") { this.teardown(); this.setPhase("idle"); return; }
    if (!this.plugin.canAnswer()) {
      new Notice(t("Set up the plugin first"));
      this.plugin.openSettings();
      return;
    }
    if (!this.plugin.ai.hasCloud()) {
      new Notice(t("A local model can't transcribe speech or speak. Point this at a cloud key and voice keeps working while text stays local."), 8000);
      return;
    }
    this.mode = "conversation";
    this.talking = true;
    this.setPhase("listening");

    // Barge-in wants a second microphone stream open alongside the recorder's.
    // Desktop grants it; a phone hands the microphone to whoever asked last,
    // which quietly kills the recording you are speaking into. On top of that
    // a phone's speaker sits next to its microphone, so the assistant hears
    // itself and interrupts itself. Not a setting — a platform fact.
    if (this.plugin.settings.allowInterrupt && !isMobile()) {
      this.stopMonitor = await startBargeMonitor({
        isSpeaking: () => this.plugin.speaker.speaking,
        threshold: this.plugin.settings.interruptSensitivity,
        onInterrupt: () => {
          this.interrupted = true;
          this.plugin.speaker.stop();
          this.setPhase("listening", t("You interrupted"));
        },
      });
    }
    this.loop();
  }

  teardown() {
    this.mode = "idle";
    this.talking = false;
    // Through stopTurn, so the turn number moves. Setting the flag alone was
    // not enough: the next turn cleared it and the old one carried on talking.
    this.stopTurn();
    this.plugin.recorder.stop();
    if (this.stopMonitor) { this.stopMonitor(); this.stopMonitor = null; }
    if (this._io) { this._io.disconnect(); this._io = null; }
    if (this._onVis) { document.removeEventListener("visibilitychange", this._onVis); this._onVis = null; }
  }

  async loop() {
    const push = this.plugin.settings.micMode === "push";
    while (this.talking) {
      try {
        this.setPhase("listening", push ? this.holdHint() : null);
        const { blob, format, hadSpeech } = await this.plugin.recorder.record({
          maxMs: push ? 60000 : 20000,
          getStop: () => !this.talking,
          pushToTalk: push,
          isPressed: () => this.pressed,
          // Feeding level into the core is what makes the reactor feel alive
          // instead of decorative.
          onLevel: (lv) => this.reactor && this.reactor.setCssProps({ "--lvl": String(Math.min(1, lv / 45)) }),
        });
        if (this.reactor) this.reactor.setCssProps({ "--lvl": "0" });
        if (!this.talking) break;
        if (!hadSpeech) { await wait(150); continue; }

        this.setPhase("thinking");
        const b64 = await blobToBase64(blob);
        let text = "";
        try { text = await this.plugin.ai.transcribe(b64, format); }
        catch (e) { new Notice(t("Something went wrong: {0}", e.message)); break; }
        if (!text || text.length < 2) { this.setPhase("listening", t("Didn't catch that")); await wait(600); continue; }

        this.setHeard(text);
        await this.turn(text, { speak: this.plugin.settings.voiceEnabled });
      } catch (e) {
        console.error("[Elton AI] loop", e);
        new Notice(t("Microphone unavailable: {0}", e.message));
        break;
      }
    }
    this.teardown();
    this.setPhase("idle");
  }
}
