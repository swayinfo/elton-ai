/* ============================================================
 *  The index, in a place of its own (5.0)
 *
 *  Search by meaning used to sit four clicks deep: Settings →
 *  Access → the «Search and the web» tile → a window, below the
 *  web switch. It is the one part of the plugin that does work
 *  you wait for and pay for, so it gets its own place — a tab in
 *  settings, and a window from the panel, the palette and the
 *  status bar. The same screen in all of them, drawn here.
 *
 *  `redraw` is how the screen asks to be drawn again when a
 *  switch decides what else belongs on it.
 * ========================================================== */

function indexScreen(c, plugin, redraw) {
  const s = plugin.settings;
  const R = plugin.index;
  const V = plugin.vault;
  const save = () => plugin.saveSettings();
  const root = c.createDiv({ cls: "oa-ix" });

  /* ── the switch ─────────────────────────────────────────── */
  const head = root.createDiv({ cls: "oa-ix-head" });
  setIcon(head.createDiv({ cls: "oa-ix-mark" }), "brain");
  const ht = head.createDiv({ cls: "oa-ix-headtext" });
  ht.createDiv({ cls: "oa-ix-title", text: t("Search by meaning") });
  ht.createDiv({ cls: "oa-ix-sub", text: t("Finds notes that say the same thing in other words. Word search is always on besides — free, with no key.") });
  new Setting(root)
    .setName(t("Use it when answering"))
    .setDesc(s.semanticSearch ? t("On: questions are matched against the index.") : t("Off: only notes containing the same words are found."))
    .addToggle((x) => x.setValue(!!s.semanticSearch).onChange(async (v) => {
      s.semanticSearch = v; await save(); redraw();
    }));

  if (!s.semanticSearch) {
    ixExplain(root, true);
    return;
  }

  /* ── the state and the button, in one card ──────────────── */
  const card = root.createDiv({ cls: "oa-ix-card" });
  const nums = card.createDiv({ cls: "oa-ix-nums" });
  const num = (label) => {
    const b = nums.createDiv({ cls: "oa-ix-num" });
    const v = b.createDiv({ cls: "oa-ix-num-v", text: "…" });
    b.createDiv({ cls: "oa-ix-num-l", text: label });
    return v;
  };
  const inIdx = num(t("in the index"));
  const waiting = num(t("waiting"));
  const time = num(t("to finish"));
  const track = card.createDiv({ cls: "oa-onb-bar oa-ix-bar" });
  const fill = track.createDiv({ cls: "oa-onb-bar-fill" });
  const row = card.createDiv({ cls: "oa-ix-row" });
  const line = row.createDiv({ cls: "oa-ix-line" });
  const btn = row.createEl("button", { cls: "mod-cta" });
  const problem = card.createDiv({ cls: "oa-index-problem is-hidden" });
  const showProblem = (text) => { problem.setText(text || ""); problem.toggleClass("is-hidden", !text); };

  const paint = async () => {
    if (!card.isConnected) return false;
    if (R.running) {
      inIdx.setText(String(R.done));
      waiting.setText(R.total ? String(Math.max(0, R.total - R.done)) : "…");
      time.setText("…");
      fill.setCssProps({ width: (R.total ? Math.max(3, Math.round(100 * R.done / R.total)) : 3) + "%" });
      line.setText(t("Indexing… It carries on in the background — this can be closed. Stopped or interrupted, it picks up where it left off."));
      btn.setText(t("Stop"));
      btn.disabled = false;
      return true;
    }
    const n = await V.indexSize();
    const est = await V.indexEstimate();
    if (!card.isConnected) return false;
    inIdx.setText(String(n));
    waiting.setText(String(est.notes));
    time.setText(est.notes ? t("~{0} min", est.minutes) : "—");
    fill.setCssProps({ width: (n + est.notes ? Math.round(100 * n / (n + est.notes)) : 100) + "%" });
    line.setText(!est.notes ? t("Everything in your vault is in it.")
      : n ? t("{0} waiting: notes written or changed since the last pass.", est.notes)
        : t("{0} notes · about {1} min. Done once; after that only the notes you change.", est.notes, est.minutes));
    btn.setText(est.notes ? (n ? t("Index {0} new notes", est.notes) : t("Index now")) : t("Everything is indexed"));
    btn.disabled = !est.notes;
    const r = R.last;
    if (r && r.saveError) showProblem(t("The index could not be saved: {0}", r.error));
    else if (r && r.failed) {
      showProblem(r.embedded
        ? t("{0} notes could not be indexed. The provider said: {1}", r.failed, r.error)
        : t("Nothing could be indexed — every request was refused. The provider said: {0}. Check the embedding model and your key on the Connection tab.", r.error));
    } else showProblem("");
    return true;
  };
  paint();
  const off = R.on(() => { paint().then((alive) => { if (!alive) off(); }); });
  btn.onclick = () => {
    if (R.running) { R.stop(); return; }
    showProblem("");
    R.run();
  };

  /* ── try it: the quickest proof it works ────────────────── */
  ixSec(root, t("Try it"));
  root.createDiv({ cls: "oa-hint", text: t("Type something the way you would ask it. These are the notes it would read first.") });
  const tryRow = root.createDiv({ cls: "oa-ix-try" });
  const q = tryRow.createEl("input", { type: "text", attr: { placeholder: t("e.g. when did I feel burnt out") } });
  const go = tryRow.createEl("button", { text: t("Find") });
  const out = root.createDiv({ cls: "oa-ix-results" });
  const find = async () => {
    const query = q.value.trim();
    if (!query) return;
    out.empty();
    go.disabled = true;
    out.createDiv({ cls: "oa-hint", text: t("Searching…") });
    let res = [];
    try { res = await V.semanticSearch(query, 6); } catch { res = []; }
    go.disabled = false;
    out.empty();
    if (!res.length) {
      out.createDiv({ cls: "oa-hint", text: (await V.indexSize())
        ? t("Nothing came back. If you changed the embedding model, the index was made by another one — rebuild it below.")
        : t("The index is empty — index your notes first.") });
      return;
    }
    for (const r of res) {
      const el = clickable(out.createDiv({ cls: "oa-ix-res" }));
      el.createDiv({ cls: "oa-ix-res-name", text: r.title || tail(r.path).replace(/\.md$/i, "") });
      el.createDiv({ cls: "oa-ix-res-path", text: r.path });
      el.createDiv({ cls: "oa-ix-res-score", text: Math.round(100 * Math.max(0, r.score)) + "%" });
      el.onclick = () => {
        const f = plugin.app.vault.getAbstractFileByPath(r.path);
        if (f instanceof TFile) plugin.app.workspace.getLeaf(false).openFile(f);
      };
    }
  };
  go.onclick = find;
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); find(); } });

  /* ── by itself ──────────────────────────────────────────── */
  ixSec(root, t("By itself"));
  new Setting(root)
    .setName(t("Keep it up to date by itself"))
    .setDesc(t("A note you write or change is added a minute after you stop typing; renamed and deleted notes are followed too. Starts once the first pass is done."))
    .addToggle((x) => x.setValue(s.autoIndex !== false).onChange(async (v) => { s.autoIndex = v; await save(); }));
  new Setting(root)
    .setName(t("Remind me to update it"))
    .setDesc(t("Once a week, if notes have piled up outside the index. A line in the corner, nothing more."))
    .addToggle((x) => x.setValue(!!s.indexRemind).onChange(async (v) => { s.indexRemind = v; await save(); }));

  /* ── what stays out ─────────────────────────────────────── */
  ixSec(root, t("Left out of the index"));
  root.createDiv({ cls: "oa-hint", text: t("Folders that are not indexed. The assistant can still open these notes when you ask for one by name — they are just never sent away in bulk. Private folders are already excluded and do not need repeating here.") });
  folderChips(root, plugin.app,
    () => V.noIndexList(),
    async (list) => { s.noIndexFolders = list.join("\n"); await save(); paint(); },
    t("Nothing left out — every folder except the private ones is indexed."),
    "folder-minus");
  const priv = V.privateList();
  if (priv.length) root.createDiv({ cls: "oa-hint", text: t("Never indexed, as private: {0}", priv.join(", ")) });

  ixExplain(root, false);

  /* ── advanced ───────────────────────────────────────────── */
  const adv = root.createEl("details", { cls: "oa-ix-fold" });
  adv.createEl("summary", { text: t("Advanced") });
  /* Only where it is in use: someone who points the plugin at an index
     another script keeps. Nobody else needs to know there is a file. */
  if (s.embedIndexPath) new Setting(adv).setName(t("Index file"))
    .setDesc(t("Already have an index from another script? Point at its .json and it gets reused — no re-indexing, no tokens spent. Leave empty to keep a private one."))
    .addText((tx) => {
      tx.setPlaceholder("Embedding/embeddings-cache.json").setValue(s.embedIndexPath || "");
      const commit = async (v) => {
        s.embedIndexPath = String(v || "").trim();
        V._emb = null;      // different file, different vectors
        await save();
        if (s.embedIndexPath && !(await V.indexSize(s.embedIndexPath))) new Notice(t("That file isn't a usable index"));
        paint();
      };
      tx.onChange(commit);
      new PathSuggest(tx.inputEl, () => allFiles(plugin.app, "json"), commit);
    });
  if (V.indexIsBorrowed) {
    const why = adv.createDiv({ cls: "oa-note" });
    why.createDiv({ cls: "oa-note-title", text: t("This index belongs to another tool") });
    why.createDiv({ text: t("Updating adds only notes it hasn't seen — nothing existing is rewritten or deleted, so whatever maintains this file keeps working.") });
  } else {
    /* Two presses, because the first pass costs money: one stray click must
       not throw away an index someone paid for. */
    let armed = false;
    const rb = new Setting(adv).setName(t("Rebuild from scratch"))
      .setDesc(t("Throws the index away and makes it again. Only needed after changing the embedding model."));
    rb.addButton((b) => b.setButtonText(t("Rebuild")).onClick(async () => {
      if (R.running) return;
      if (!armed) {
        armed = true;
        b.setButtonText(t("Press again to rebuild")).setWarning();
        return;
      }
      b.setDisabled(true);
      try {
        V._emb = {};
        V._embFrom = V.cachePath();
        await V.saveEmbeddings();
        R.run();
      } catch (e) {
        new Notice(t("The index could not be saved: {0}", e.message));
      }
      redraw();
    }));
  }
}

/** What indexing is, in plain words — open when meaning is still off. */
function ixExplain(c, open) {
  const box = c.createEl("details", { cls: "oa-ix-fold oa-ix-explain" });
  if (open) box.open = true;
  box.createEl("summary", { text: t("What indexing does, in plain words") });
  box.createEl("p", { text: t("Word search only finds notes containing the words you typed. Ask about «burnout» and a note that says «I have nothing left in the tank» will not come up, though it is exactly what you meant.") });
  box.createEl("p", { text: t("Indexing fixes that. Each note is sent once to your provider, which returns a long list of numbers describing what the note is about — its meaning, expressed as coordinates. That list is kept in a file inside your vault. When you ask something, your question is turned into the same kind of numbers and compared against them, so notes about the same thing come up whatever words they use.") });
  box.createEl("p", { text: t("Two things to know: the pass costs tokens, roughly a small fraction of a cent per note, and it happens once per note — only notes you change afterwards are done again. And the text of every note that gets indexed is sent to your provider, which is why private folders are excluded from it and why you can leave more folders out below.") });
}

function ixSec(c, text) { c.createDiv({ cls: "oa-sec", text }); }

/** The same screen as a window: from the panel, the palette, the status bar. */
class IndexModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    this.modalEl.addClass("oa-ix-modal");
    this.draw();
  }

  draw() {
    const c = this.contentEl;
    const back = keepScroll(c);
    c.empty();
    indexScreen(c, this.plugin, () => this.draw());
    back();
  }

  onClose() { this.contentEl.empty(); }
}
