/* ============================================================
 *  The MCP tab (5.0): who writes the answers, and the vault for
 *  other agents. The machinery is in 62-engines.js.
 * ========================================================== */

function mcpCopy(parent, value) {
  const btn = parent.createEl("button", { cls: "oa-copy" });
  setIcon(btn.createSpan(), "copy");
  btn.createSpan({ text: t("Copy") });
  btn.onclick = async () => {
    try { await navigator.clipboard.writeText(value); btn.lastChild.setText(t("Copied")); }
    catch { btn.lastChild.setText(t("Could not copy")); }
    window.setTimeout(() => { btn.lastChild.setText(t("Copy")); }, 1600);
  };
  return btn;
}

/** «Windows voice» where it is Windows: people know their own computer's voice by that name. */
function systemVoiceLabel() {
  if (Platform.isWin) return t("Windows voice");
  if (Platform.isMacOS) return t("macOS voice");
  return t("System voice");
}

/** Switch who answers; the voice follows — free by default, the nice one by choice. */
async function chooseEngine(plugin, id) {
  const s = plugin.settings;
  const was = engineOf(s);
  const next = id === "api" ? "" : id;
  if (!was && next) {
    // The person came for their subscription, not for a balance: speech
    // costs nothing by default. Remembered, so going back restores it.
    s.ttsBeforeEngine = s.ttsEngine;
    s.ttsEngine = "system";
  } else if (was && !next && s.ttsBeforeEngine) {
    s.ttsEngine = s.ttsBeforeEngine;
    s.ttsBeforeEngine = "";
  }
  s.engine = next;
  await plugin.saveSettings();
  await plugin.mcp.sync().catch(() => {});
}

function mcpScreen(c, plugin, redraw) {
  const s = plugin.settings;
  const save = () => plugin.saveSettings();
  const root = c.createDiv({ cls: "oa-ix oa-eng" });

  const head = root.createDiv({ cls: "oa-ix-head" });
  setIcon(head.createDiv({ cls: "oa-ix-mark" }), "plug-zap");
  const ht = head.createDiv({ cls: "oa-ix-headtext" });
  ht.createDiv({ cls: "oa-ix-title", text: t("Your subscription and MCP") });
  ht.createDiv({ cls: "oa-ix-sub", text: t("Have Claude Code or Codex? Then they can write the answers — through your own Claude or ChatGPT subscription, with no balance to top up. And the agents you already use can work with your vault.") });

  if (!enginesAvailable()) {
    const card = root.createDiv({ cls: "oa-ix-card oa-eng-note" });
    card.createDiv({ text: t("This works only on a computer: a phone cannot start programs.") });
    card.createDiv({ cls: "oa-hint", text: engineOf({ engine: s.engine }) || ENGINE_IDS.includes(s.engine)
      ? t("On your computer the answers come from {0}. Messages from this phone go through it while the computer is on and Obsidian is open.", ENGINE_LABELS[s.engine])
      : t("Set it up in Obsidian on your computer. Messages from the phone and Telegram then go through it while it is on.") });
    return;
  }

  /* ── who writes the answers ─────────────────────────────── */
  root.createDiv({ cls: "oa-sec", text: t("Who writes the answers") });
  const grid = root.createDiv({ cls: "oa-eng-grid", attr: { role: "radiogroup" } });
  const current = engineOf(s) || "api";
  const prov = PROVIDERS[s.provider] || {};
  const options = [
    { id: "api", icon: "sparkles", title: t("The model from the AI tab"),
      sub: plugin.ai.isConfigured() ? `${prov.label || s.provider} · ${shortModel(s.models[s.provider] || prov.model || "")}` : t("Not set up yet") },
    { id: "claude", icon: "terminal", title: "Claude Code", sub: t("Your Claude subscription: Pro or Max") },
    { id: "codex", icon: "terminal", title: "Codex", sub: t("Your ChatGPT subscription: Plus or Pro") },
  ];
  for (const o of options) {
    const on = o.id === current;
    const card = grid.createDiv({ cls: "oa-eng-opt" + (on ? " is-on" : ""), attr: { role: "radio", tabindex: "0", "aria-checked": on ? "true" : "false" } });
    const top = card.createDiv({ cls: "oa-eng-opt-top" });
    setIcon(top.createSpan({ cls: "oa-eng-opt-icon" }), o.icon);
    top.createSpan({ cls: "oa-eng-opt-title", text: o.title });
    top.createSpan({ cls: "oa-eng-radio" });
    card.createDiv({ cls: "oa-eng-opt-sub", text: o.sub });
    const st = card.createDiv({ cls: "oa-eng-st" });
    let ready = o.id === "api";
    if (o.id === "api") {
      st.addClass(plugin.ai.isConfigured() ? "is-ok" : "is-warn");
      st.setText(plugin.ai.isConfigured() ? t("Ready") : t("Needs a key on the AI tab"));
    } else {
      st.setText(t("Looking for it…"));
      findEngine(plugin, o.id).then((info) => {
        st.empty();
        if (!info || info.error) {
          st.addClass("is-warn");
          st.appendText(t("Not installed") + " · ");
          const a = st.createEl("a", { text: t("how to install"), href: ENGINE_INSTALL[o.id] });
          a.onclick = (e) => e.stopPropagation();
          return;
        }
        if (info.signedIn === false) {
          st.addClass("is-warn");
          st.setText(t("Installed, not signed in: run «{0}» in a terminal", ENGINE_LOGIN[o.id]));
          return;
        }
        ready = true;
        st.addClass("is-ok");
        st.setText([t("Ready"), info.version, info.how].filter(Boolean).join(" · "));
      });
    }
    const pick = async () => {
      if (on) return;
      if (!ready) {
        st.addClass("is-shake");
        window.setTimeout(() => st.removeClass("is-shake"), 400);
        return;
      }
      await chooseEngine(plugin, o.id);
      redraw();
    };
    card.onclick = pick;
    card.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } };
  }

  const engine = engineOf(s);
  if (engine) {
    const card = root.createDiv({ cls: "oa-ix-card oa-eng-card" });

    // Model: the program's own default unless asked otherwise.
    if (engine === "claude") {
      new Setting(card).setName(t("Model"))
        .setDesc(t("As set in Claude Code, or one of these. Opus is the cleverest, Haiku the quickest."))
        .addDropdown((d) => {
          d.addOption("", t("As set in Claude Code"));
          d.addOption("opus", "Opus");
          d.addOption("sonnet", "Sonnet");
          d.addOption("haiku", "Haiku");
          d.setValue((s.engineModel || {}).claude || "").onChange(async (v) => { s.engineModel.claude = v; await save(); });
        });
    } else {
      new Setting(card).setName(t("Model"))
        .setDesc(t("Empty means the one Codex uses by default. A name such as gpt-5.6-luna answers faster."))
        .addText((tx) => tx.setPlaceholder(t("as set in Codex")).setValue((s.engineModel || {}).codex || "")
          .onChange(async (v) => { s.engineModel.codex = v.trim(); await save(); }));
    }

    // The voice: free by default, the nice one when wanted.
    const vs = new Setting(card).setName(t("Voice of the answers"));
    const cloudOK = plugin.ai.hasCloud();
    vs.setDesc(cloudOK
      ? t("The system voice is free. The Elton AI voice sounds alive and is paid from the balance on the AI tab.")
      : t("The system voice is free. For the lively Elton AI voice, add a key on the AI tab."));
    const pills = vs.controlEl.createDiv({ cls: "oa-eng-pills" });
    const pill = (value, label, enabled) => {
      const b = pills.createEl("button", { cls: "oa-eng-pill" + (s.ttsEngine === value ? " is-on" : ""), text: label });
      b.disabled = !enabled;
      b.onclick = async () => { s.ttsEngine = value; s.ttsBeforeEngine = s.ttsBeforeEngine || ""; await save(); redraw(); };
    };
    pill("system", systemVoiceLabel(), true);
    pill("cloud", s.provider === "obsimind" || !cloudOK ? t("Elton AI voice") : t("Cloud voice ({0})", prov.label || s.provider), cloudOK);
    if (!s.voiceEnabled) card.createDiv({ cls: "oa-hint", text: t("Voice replies are off on the Voice tab — this applies when you turn them on.") });

    // Proof, not a promise: one real answer.
    const test = new Setting(card).setName(t("Check it"))
      .setDesc(t("One short question, answered the way the panel will answer."));
    const out = card.createDiv({ cls: "oa-eng-test is-hidden" });
    test.addButton((b) => b.setButtonText(t("Ask")).setCta().onClick(async () => {
      b.setDisabled(true).setButtonText(t("Waiting…"));
      out.removeClass("is-hidden");
      out.removeClass("is-bad");
      out.setText(t("{0} is thinking…", ENGINE_LABELS[engine]));
      const t0 = Date.now();
      try {
        const a = new CliAgent(plugin, engine);
        const reply = await a.run([], t("Reply in one short sentence: are you working, and which model are you?"), {
          onEvent: () => {}, confirm: async () => false, channel: "test",
        });
        out.setText(t("Answered in {0} s: «{1}»", ((Date.now() - t0) / 1000).toFixed(1), String(reply || "").slice(0, 300)));
      } catch (e) {
        out.addClass("is-bad");
        out.setText(String((e && e.message) || e));
      } finally { b.setDisabled(false).setButtonText(t("Ask")); }
    }));

    const ul = card.createEl("ul", { cls: "oa-eng-facts" });
    for (const x of [
      t("It gets only the plugin's tools. The program's own files and terminal are switched off, so private folders, access levels and the edit history hold as usual."),
      t("It looks at pictures itself. The microphone and search by meaning still go through the key on the AI tab."),
      t("It runs on this computer: answers to the phone and Telegram need it on, with Obsidian open."),
      t("The plugin takes nothing for this. Answers count toward your subscription's limits, as in the program itself."),
    ]) ul.createEl("li", { text: x });

    const fold = card.createEl("details", { cls: "oa-ix-fold" });
    fold.createEl("summary", { text: t("Where the program is") });
    new Setting(fold).setName(t("Path to {0}", ENGINE_LABELS[engine]))
      .setDesc(t("Empty means it is found by itself. Fill in only if it is installed somewhere unusual."))
      .addText((tx) => tx.setPlaceholder(t("found by itself")).setValue((s.enginePath || {})[engine] || "")
        .onChange(async (v) => { s.enginePath[engine] = v.trim(); _engineFound[engine] = null; await save(); }));
  }

  /* ── the vault for other agents ─────────────────────────── */
  root.createDiv({ cls: "oa-sec", text: t("Your vault for other agents") });
  new Setting(root)
    .setName(t("Open the vault to agents on this computer"))
    .setDesc(t("Claude Code, Codex, Cursor or any MCP client get the plugin's tools — with the same permissions, private folders and edit history. Only while Obsidian is open, and only from this computer."))
    .addToggle((x) => x.setValue(!!s.mcp.serve).onChange(async (v) => {
      s.mcp.serve = v;
      await save();
      try { await plugin.mcp.sync(); } catch (e) { new Notice(t("Could not start the server: {0}", (e && e.message) || e), 8000); }
      redraw();
    }));
  if (s.mcp.serve) {
    const card = root.createDiv({ cls: "oa-ix-card oa-eng-card" });
    const url = plugin.mcp.externalUrl();
    card.createDiv({ cls: "oa-note-title", text: t("Server address") });
    const line = card.createDiv({ cls: "oa-eng-url" });
    line.createEl("code", { text: url || "…" });
    if (url) mcpCopy(line, url);
    card.createDiv({ cls: "oa-hint", text: t("The address contains a secret key: whoever has it reaches the vault from this computer. Do not post it anywhere.") });

    const row = card.createDiv({ cls: "oa-eng-actions" });
    for (const id of ENGINE_IDS) {
      const b = row.createEl("button", { text: t("Add to {0}", ENGINE_LABELS[id]) });
      b.onclick = async () => {
        b.disabled = true;
        try {
          await connectEngine(plugin, id);
          new Notice(t("Added to {0}. Start a new session there — the server is called «{1}».", ENGINE_LABELS[id], MCP_NAME), 8000);
        } catch (e) { new Notice(String((e && e.message) || e), 10000); }
        finally { b.disabled = false; }
      };
    }
    let armed = false;
    const regen = row.createEl("button", { cls: "oa-eng-regen", text: t("New address") });
    regen.onclick = async () => {
      if (!armed) { armed = true; regen.setText(t("Press again: agents using the old one lose access")); return; }
      s.mcp.token = randomToken();
      await save();
      redraw();
    };
    card.createDiv({ cls: "oa-hint", text: t("Changes made by an agent are in the edit history on the Access tab and are undone there. Deleting a note asks here, in Obsidian, first.") });
  }
}

/** «anthropic/claude-sonnet-5.5» → «claude-sonnet-5.5»: the vendor is in the provider line already. */
function shortModel(id) { return String(id || "").split("/").pop(); }
