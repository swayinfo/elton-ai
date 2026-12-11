/* ============================================================
 *  Chat mode
 *
 *  The reactor is built for talking; this is built for reading.
 *  Same agent, same tools, same permissions underneath — only the
 *  surface differs, and the toggle lives in the panel header so
 *  switching is one click mid-conversation.
 *
 *  Bubbles, the copy button, the animated "thinking" line and the
 *  source list all follow the pattern already proven in the
 *  Explainator script, so the two feel like one family.
 * ========================================================== */

/* The copy button used to carry its two Lucide glyphs as markup and hand them
   to innerHTML. Obsidian ships the same icons, so setIcon draws them without
   the plugin ever writing HTML into the document. */

/**
 * The answer as it arrives, shaped like the finished one.
 *
 * Not the markdown renderer: half a table or an unclosed fence renders as noise
 * that rearranges itself on every token. This knows only what is safe to show
 * half-written — headings, list items, bold, links shown as their text — and
 * hides a marker until its pair has arrived, so «**» never flashes on screen.
 */
function renderDraft(el, text) {
  el.empty();
  const inline = (line, s) => {
    let rest = s
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\[\[?[^\]]*$|\]\([^)]*$/, "");          // a link still arriving
    const parts = rest.split("**");
    if (parts.length % 2 === 0) parts[parts.length - 2] += parts.pop();   // unclosed bold: plain for now
    parts.forEach((p, i) => { if (p) (i % 2 ? line.createEl("strong", { text: p }) : line.appendText(p)); });
  };
  for (const raw of String(text).split("\n")) {
    const h = /^\s*#{1,6}\s+(.*)$/.exec(raw);
    const li = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(raw);
    if (!raw.trim()) { el.createDiv({ cls: "oa-draft-gap" }); continue; }
    if (/^\s*(---+|\*\*\*+|\|)/.test(raw)) continue;         // rules and tables wait for the real render
    if (h) { inline(el.createDiv({ cls: "oa-draft-h" }), h[1]); continue; }
    if (li) {
      const row = el.createDiv({ cls: "oa-draft-li" });
      if (li[1].length >= 2) row.addClass("is-nested");
      row.createSpan({ cls: "oa-draft-mark", text: li[2] ? li[2] + "." : "•" });
      inline(row.createSpan(), li[3]);
      continue;
    }
    inline(el.createDiv({ cls: "oa-draft-p" }), raw);
  }
}

/** One message pair's worth of DOM, with the controls that hang off it. */
class ChatLog {
  constructor(view, el) {
    this.view = view;
    this.el = el;
  }

  clear() { this.el.empty(); }

  atBottom() {
    return this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight < 60;
  }

  scroll(force) {
    // Only follow the conversation if the reader is already at the bottom —
    // yanking the view down while they are reading older text is hostile.
    if (force || this.atBottom()) this.el.scrollTop = this.el.scrollHeight;
  }

  empty(configured) {
    if (this.view.chatWrap) this.view.chatWrap.addClass("is-empty");
    const box = this.el.createDiv({ cls: "oa-chat-empty" });
    const ic = box.createDiv({ cls: "oa-chat-empty-icon" });
    setIcon(ic, configured ? "message-circle" : "settings");
    box.createDiv({ cls: "oa-chat-empty-title",
      text: configured ? t("Ask me anything about your notes") : t("Set up the plugin first") });
    box.createDiv({ cls: "oa-chat-empty-sub",
      text: configured ? t("I search your vault and answer from it. Switch to the reactor any time to talk instead.")
                       : t("Add a provider and a key in settings, then we can start.") });
    if (configured) {
      this.view.noteActs = box.createDiv({ cls: "oa-note-acts" });
      this.view.paintNoteActs();
    }
    if (!configured) {
      const b = box.createEl("button", { cls: "mod-cta", text: t("Open settings") });
      b.onclick = () => this.view.plugin.openSettings();
      return;
    }
    // The scenarios double as the answer to "what do I even ask it" — the
    // question every empty chat window poses and few of them answer.
    const pinned = pinnedScenarios(this.view.plugin.settings).slice(0, 6);
    if (!pinned.length) return;
    // Wrapping here, unlike under the reactor: an empty chat is mostly space,
    // and this is the one place the chips are meant to be read as a menu.
    const row = box.createDiv({ cls: "oa-scen-row is-wrap" });
    for (const sc of pinned) {
      const chip = row.createEl("button", { cls: "oa-scen-chip" });
      chip.createSpan({ cls: "oa-scen-chip-emoji", text: sc.emoji || "✨" });
      chip.createSpan({ cls: "oa-scen-chip-name", text: sc.name || t("Custom scenario") });
      chip.onclick = () => this.view.runScenario(sc);
    }
  }

  /** `pics`: picture URLs sent just now; saved ones come as ![[…]] in the text. */
  user(text, pics = []) {
    const e = this.el.querySelector(".oa-chat-empty");
    if (e) e.remove();
    if (this.view.chatWrap) this.view.chatWrap.removeClass("is-empty");
    const { paths, text: words } = splitEmbeds(text);
    const app = this.view.app;
    const urls = pics.slice();
    if (!urls.length) {
      for (const p of paths) {
        const f = app.vault.getAbstractFileByPath(p) || (app.metadataCache.getFirstLinkpathDest ? app.metadataCache.getFirstLinkpathDest(p, "") : null);
        if (f instanceof TFile) urls.push(app.vault.getResourcePath(f));
      }
    }
    const msg = this.el.createDiv({ cls: "oa-bubble oa-bubble-user oa-bubble-in" + (urls.length ? " has-pics" : "") });
    if (urls.length) {
      const row = msg.createDiv({ cls: "oa-bubble-pics" });
      for (const u of urls) row.createEl("img", { attr: { src: u, alt: "" } }).addEventListener("load", () => this.scroll());
    }
    if (words) msg.createDiv({ text: words });
    this.scroll(true);
    return msg;
  }

  /** The assistant's side: a bubble that starts as a thinking indicator. */
  assistant() {
    const e = this.el.querySelector(".oa-chat-empty");
    if (e) e.remove();
    if (this.view.chatWrap) this.view.chatWrap.removeClass("is-empty");
    const group = this.el.createDiv({ cls: "oa-bubble-group oa-bubble-in" });
    const bubble = group.createDiv({ cls: "oa-bubble oa-bubble-ai" });
    const actions = group.createDiv({ cls: "oa-bubble-actions" });
    this.scroll(true);

    let text = "";
    const view = this.view;

    const thinking = (status) => {
      bubble.empty();
      actions.empty();
      const ind = bubble.createDiv({ cls: "oa-typing" });
      const dots = ind.createDiv({ cls: "oa-typing-dots" });
      for (let i = 0; i < 3; i++) dots.createDiv({ cls: "oa-typing-dot" });
      ind.createSpan({ cls: "oa-typing-text", text: status || t("Thinking…") });
      this.scroll();
    };

    const status = (s) => {
      const el = bubble.querySelector(".oa-typing-text");
      if (!el) return;
      el.textContent = s;
      // Restart the fade so a changed status reads as a new step, not a typo.
      el.classList.remove("oa-typing-text");
      void el.offsetWidth;
      el.classList.add("oa-typing-text");
    };

    /**
     * The answer so far, while it is still arriving.
     *
     * Plain text, not rendered markdown: half a fenced block or an unclosed
     * bold marker renders as garbage that then rearranges itself on the next
     * token. The finished answer is rendered properly a moment later.
     */
    const draft = (text) => {
      if (!text) { thinking(); return; }
      bubble.empty();
      actions.empty();
      renderDraft(bubble.createDiv({ cls: "oa-draft" }), text);
      this.scroll();
    };

    const content = async (md, sources, costLine, changes = []) => {
      text = md;
      bubble.empty();
      actions.empty();
      const body = bubble.createDiv({ cls: "oa-md" });
      await MarkdownRenderer.render(view.app, md, body, "", view.plugin);
      linkNotes(view, body);

      // A footnote, in the muted colour reserved for things you may ignore.
      if (costLine) bubble.createDiv({ cls: "oa-cost", text: costLine });
      const paid = view._paidHint; view._paidHint = null;
      if (paid) {
        const note = bubble.createDiv({ cls: "oa-paid-note" });
        note.createSpan({ text: t("This answer took credits: {0} is not part of Unlimited.", paid) + " " });
        const sw = note.createEl("button", { text: t("Answer with the quick model") });
        sw.onclick = async () => {
          const s = view.plugin.settings;
          s.models = s.models || {};
          s.models.obsimind = UNLIM.model;
          await view.plugin.saveSettings();
          note.setText(t("Answers now come from the quick model."));
        };
      }

      if (sources && sources.length) {
        const src = bubble.createDiv({ cls: "oa-sources" });
        src.createSpan({ text: "📚 " + t("Sources: ") });
        sources.forEach((n, i) => {
          const link = src.createSpan({ cls: "oa-source-link", text: n.title });
          link.onclick = () => {
            const f = view.app.vault.getAbstractFileByPath(n.path);
            if (f instanceof TFile) view.plugin.vault.openNote(f);
          };
          if (i < sources.length - 1) src.createSpan({ text: ", " });
        });
      }

      const copy = actions.createEl("button", { cls: "oa-bubble-btn" });
      const label = (icon, txt) => { copy.empty(); setIcon(copy, icon); copy.createSpan({ text: txt }); };
      label("copy", t("Copy"));
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text);
          label("check", t("Copied"));
          copy.addClass("is-done");
          window.setTimeout(() => { label("copy", t("Copy")); copy.removeClass("is-done"); }, 1300);
        } catch { new Notice(t("Could not copy")); }
      };

      /* What this answer changed in the vault, undone in one press. Before
         5.0 Undo lived in the settings and in words ("undo that"); the place
         people look for it is right under what was done. */
      /* A note this answer created goes with everything done to it since:
         undoing its own later edits first would make the note look "changed
         since", and the create would then refuse to undo. */
      const all = (changes || []).filter((e) => e && e.id);
      const made = new Set(all.filter((e) => e.kind === "create").map((e) => e.path));
      const done = all.filter((e) => e.kind === "create" || !made.has(e.path));
      const J = view.plugin.journal;
      if (done.length && J) {
        const un = actions.createEl("button", { cls: "oa-bubble-btn oa-undo" });
        const ul = (icon, txt) => { un.empty(); setIcon(un, icon); un.createSpan({ text: txt }); };
        ul("undo-2", t("Undo"));
        un.setAttr("aria-label", done.map((e) => changeLabel(e)).join("\n"));
        actions.addClass("is-pinned");
        let insist = false;
        un.onclick = async () => {
          un.disabled = true;
          let last = null;
          for (const e of done.slice().reverse()) {
            const r = await J.undo(e.id, { force: insist || (e.kind === "create" && all.some((x) => x !== e && x.path === e.path)) });
            last = r;
            if (r && !r.ok && r.changed && !insist) {
              insist = true;
              un.disabled = false;
              ul("alert-triangle", t("Undo anyway"));
              new Notice(r.text, 6000);
              return;
            }
          }
          ul("check", t("Undone"));
          un.addClass("is-done");
          if (last && last.text) new Notice(last.text);
        };
      }

      // Reading the answer aloud is optional here — this is the mode you
      // pick when you would rather read than listen.
      if (view.plugin.settings.voiceEnabled) {
        const play = actions.createEl("button", { cls: "oa-bubble-btn oa-play" });
        setIcon(play, "volume-2");
        play.createSpan({ text: t("Read aloud") });
        // Keep the whole row visible while it reads, or the control you need
        // to stop it fades out the moment the pointer leaves.
        play.onclick = () => {
          actions.toggleClass("is-pinned", !play.hasClass("is-playing"));
          view.speakText(text, play).finally(() => actions.removeClass("is-pinned"));
        };
      }

      this.scroll();
    };

    const failed = (message) => {
      bubble.empty();
      actions.empty();
      bubble.addClass("is-error");
      bubble.createDiv({ text: message });
      this.scroll();
    };

    thinking();
    return { thinking, status, draft, content, failed, bubble };
  }
}

/**
 * [[Links]] in an answer, made to work.
 *
 * MarkdownRenderer draws them as links, but outside a note nothing listens
 * for the click — they looked clickable and did nothing. A click opens the
 * note in the editing area (never in the panel itself); Ctrl/Cmd opens it in
 * a new tab; hovering shows the usual preview.
 */
function linkNotes(view, el) {
  el.querySelectorAll("a.internal-link").forEach((a) => {
    const target = a.getAttribute("data-href") || a.getAttribute("href") || "";
    const open = (ev) => {
      ev.preventDefault();
      const path = target.split("#")[0];
      const f = view.app.metadataCache.getFirstLinkpathDest(path, "");
      if (f instanceof TFile) view.plugin.vault.openNote(f, { newTab: ev.ctrlKey || ev.metaKey || ev.button === 1 });
      else new Notice(t("No note called «{0}».", path));
    };
    a.addEventListener("click", open);
    a.addEventListener("auxclick", (ev) => { if (ev.button === 1) open(ev); });
    a.addEventListener("mouseover", (ev) => {
      view.app.workspace.trigger("hover-link", {
        event: ev, source: "preview", hoverParent: view, targetEl: a, linktext: target, sourcePath: "",
      });
    });
  });
}
