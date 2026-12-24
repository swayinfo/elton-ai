/* ============================================================
 *  Vault access — scope, search, edits
 *
 *  Everything the assistant does to notes goes through this class,
 *  which is also where the permission settings are enforced. The
 *  model is never trusted to respect them: a tool call for a note
 *  outside the allowed folders is refused here, not in the prompt.
 * ========================================================== */

const STOPWORDS = new Set(
  ("и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам сказал ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто человек чего раз тоже себе под жизнь будет ж тогда кто этот того потому этого какой совсем ним здесь этом один почти мой тем чтобы нее кажется сейчас были куда зачем сказать всех никогда сегодня можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая много разве三 эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между " +
   "the a an and or but if then else for to of in on at by with from as is are was were be been being it its this that these those i you he she we they me him her them my your his their our not no yes do does did have has had will would can could should may might must about into over under again more most other some such only own same so than too very just now here there what which who whom when where why how all any both each few nor own s t don t s")
    .split(/\s+/).filter(Boolean)
);

function tokenize(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

/**
 * A vector as bytes instead of as text.
 *
 * A thousand numbers written out as "-0.01282," weigh about sixteen kilobytes;
 * the same thousand numbers as raw four-byte floats weigh four, five once
 * base64 has padded them. On a vault of twenty-five thousand notes that is the
 * difference between a four-hundred-megabyte index and a hundred-and-thirty
 * megabyte one — and four hundred is past the length JavaScript allows a single
 * string to be, which is exactly where indexing used to die.
 *
 * Precision is not lost: the provider returns single-precision floats anyway,
 * and the text form was already rounded to five decimals.
 */
function packVector(arr) {
  const f = arr instanceof Float32Array ? arr : new Float32Array(arr);
  const bytes = new Uint8Array(f.buffer, f.byteOffset, f.byteLength);
  let s = "";
  // String.fromCharCode blows the argument stack on long arrays, hence chunks.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function unpackVector(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

class VaultBridge {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.index = null;        // BM25, built lazily, lives for the session
    this.indexing = false;
    this.undoStack = [];      // {path, before} — powers "undo that"
  }

  get s() { return this.plugin.settings; }

  /* ── scope ──────────────────────────────────────────────── */
  scopeList() {
    return String(this.s.scopeFolders || "")
      .split("\n").map((x) => x.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean);
  }

  /** Folders the assistant must never read, whatever else is configured. */
  privateList() {
    return String(this.s.privateFolders || "")
      .split("\n").map((x) => x.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean);
  }

  /**
   * Is this path private?
   *
   * Separate from the working scope on purpose. Scope answers "where should it
   * work" and has three modes that exclude each other — you cannot say "work
   * only in Projects" AND "never look in Health" with one setting. This answers
   * a different question, "what must never leave this machine", and it wins
   * over everything: scope, the note open on screen, search, the index.
   */
  isPrivate(path) {
    const list = this.privateList();
    if (!list.length) return false;
    const p = String(path || "");
    return list.some((f) => p === f || p.startsWith(f + "/"));
  }

  /** Is this path inside what the user allowed the assistant to touch? */
  inScope(path) {
    // First, and regardless of mode. Everything that reads a note goes through
    // here, so this one line is what makes "private" mean private.
    if (this.isPrivate(path)) return false;
    const mode = this.s.scopeMode;
    if (mode === "all") return true;
    const list = this.scopeList();
    if (!list.length) return mode === "exclude";
    const hit = list.some((f) => path === f || path.startsWith(f + "/"));
    return mode === "include" ? hit : !hit;
  }

  files() {
    return this.app.vault.getMarkdownFiles().filter((f) => this.inScope(f.path));
  }

  /** Resolve a model-supplied path leniently — it often gives a title. */
  resolve(pathOrTitle) {
    const raw = String(pathOrTitle || "").trim().replace(/^\[\[|\]\]$/g, "");
    if (!raw) return null;
    const direct = this.app.vault.getAbstractFileByPath(normalizePath(raw));
    if (direct instanceof TFile && this.inScope(direct.path)) return direct;
    const withExt = this.app.vault.getAbstractFileByPath(normalizePath(raw.endsWith(".md") ? raw : raw + ".md"));
    if (withExt instanceof TFile && this.inScope(withExt.path)) return withExt;
    const want = raw.replace(/\.md$/i, "").toLowerCase();
    const all = this.files();
    return all.find((f) => f.basename.toLowerCase() === want)
        || all.find((f) => f.basename.toLowerCase().includes(want))
        || null;
  }

  /* ── keyword search (BM25) ──────────────────────────────── */
  async buildIndex() {
    if (this.indexing) return;
    this.indexing = true;
    try {
      const files = this.files();
      const docs = [];
      const df = new Map();
      for (const f of files) {
        let text = "";
        try { text = await this.app.vault.cachedRead(f); } catch { continue; }
        // The title is worth more than a body mention, so it goes in twice.
        const terms = tokenize(f.basename + " " + f.basename + " " + stripMarkdown(text).slice(0, 20000));
        if (!terms.length) continue;
        const tf = new Map();
        for (const w of terms) tf.set(w, (tf.get(w) || 0) + 1);
        for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1);
        docs.push({ path: f.path, title: f.basename, tf, len: terms.length });
      }
      const avg = docs.reduce((a, d) => a + d.len, 0) / (docs.length || 1);
      this.index = { docs, df, avg, n: docs.length };
    } finally { this.indexing = false; }
  }

  async keywordSearch(query, limit = 8) {
    if (!this.index) await this.buildIndex();
    const idx = this.index;
    if (!idx || !idx.docs.length) return [];
    const qs = tokenize(query);
    if (!qs.length) return [];
    const k1 = 1.5, b = 0.75;
    const scored = [];
    for (const d of idx.docs) {
      let score = 0;
      for (const w of qs) {
        const f = d.tf.get(w);
        if (!f) continue;
        const n = idx.df.get(w) || 1;
        const idf = Math.log(1 + (idx.n - n + 0.5) / (n + 0.5));
        score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / idx.avg));
      }
      if (score > 0) scored.push({ path: d.path, title: d.title, score });
    }
    return scored.sort((a, b2) => b2.score - a.score).slice(0, limit);
  }

  /* ── meaning-based search (optional) ────────────────────── */
  cachePath() {
    return this.s.embedIndexPath
      ? normalizePath(this.s.embedIndexPath)
      : normalizePath(this.plugin.manifest.dir + "/embeddings.json");
  }

  /**
   * Finished batches, appended beside the index as they come in.
   *
   * This is the autosave. Rewriting the whole index is hundreds of megabytes
   * for a big vault, so it used to happen every two minutes at best — and a
   * closed laptop, a crash or a quit in between threw that much paid work
   * away, and the run felt stuck while it wrote. A line per note costs
   * nothing to append, survives anything, and the next run simply starts
   * where this one stopped. The log is folded into the index at the end of
   * a full pass.
   */
  logPath() { return this.cachePath() + ".log"; }

  /** The index file and its log are written one thing at a time. */
  embQueue(fn) {
    const run = (this._embQ || Promise.resolve()).then(fn, fn);
    this._embQ = run.catch(() => {});
    return run;
  }

  async appendEmbedLog(records) {
    if (!records.length) return;
    const text = records.map((r) => JSON.stringify(r)).join("\n") + "\n";
    await this.embQueue(async () => {
      const a = this.app.vault.adapter;
      const p = this.logPath();
      if (await a.exists(p)) await a.append(p, text);
      else await a.write(p, text);
      this._embLogLines = (this._embLogLines || 0) + records.length;
    });
  }

  /**
   * Read the vector off an entry, whichever tool wrote it.
   * Indexes built by the older vault scripts store it under `embedding`;
   * this plugin writes `v`. Reading both is what lets an existing index be
   * reused instead of rebuilt at the user's expense.
   */
  static vectorOf(entry) {
    if (!entry) return null;
    if (typeof entry.b === "string" && entry.b) {
      // Unpacked once and kept on the entry, because search walks every entry
      // on every query. Hidden from JSON.stringify on purpose: the packed form
      // is what belongs in the file.
      if (!entry.__v) {
        try {
          Object.defineProperty(entry, "__v", { value: unpackVector(entry.b), configurable: true });
        } catch { return null; }
      }
      return entry.__v;
    }
    const v = entry.v || entry.embedding || null;
    return Array.isArray(v) && v.length ? v : null;
  }

  /** Does this entry hold a vector? Asked often; must not unpack anything. */
  static hasVector(entry) {
    if (!entry) return false;
    if (typeof entry.b === "string" && entry.b) return true;
    const v = entry.v || entry.embedding;
    return Array.isArray(v) && v.length > 0;
  }

  async loadEmbeddings() {
    if (this._emb && this._embFrom === this.cachePath()) return this._emb;
    try {
      const p = this.cachePath();
      this._embFrom = p;
      if (await this.app.vault.adapter.exists(p)) {
        this._emb = JSON.parse((await this.app.vault.adapter.read(p)) || "{}");
      } else if (await this.app.vault.adapter.exists(p + ".part")) {
        // A save cut off before the rename leaves the new copy under this
        // name. Every vector in it has been paid for; try it before giving up.
        this._emb = JSON.parse((await this.app.vault.adapter.read(p + ".part")) || "{}");
      } else this._emb = {};
      // Then what was appended since the index was last written whole.
      this._embLogLines = 0;
      const log = this.logPath();
      if (await this.app.vault.adapter.exists(log)) {
        const raw = (await this.app.vault.adapter.read(log)) || "";
        for (const line of raw.split("\n")) {
          if (!line) continue;
          try {
            const r = JSON.parse(line);
            if (r.d) delete this._emb[r.k];
            else if (r.k && r.e) this._emb[r.k] = r.e;
            this._embLogLines++;
          } catch { /* a line cut off by a crash: that note is simply done again */ }
        }
      }
      // Someone who indexed a large vault before vectors were packed has a
      // file of plain numbers, and at twenty-five thousand notes it is within
      // a couple of thousand of the size the engine refuses to hold. Repack it
      // on the way in; the file itself changes at the next save.
      if (!this.indexIsBorrowed) this.compactEmbeddings();
    } catch (e) {
      console.warn("[Elton AI] could not read the index:", e.message);
      this._emb = {};
    }
    return this._emb;
  }

  /** Text vectors become packed ones. Our own index only — a borrowed file
      belongs to whoever wrote it and keeps the shape that tool expects. */
  compactEmbeddings() {
    const emb = this._emb || {};
    for (const key of Object.keys(emb)) {
      const e = emb[key];
      const v = e && (e.v || e.embedding);
      if (!Array.isArray(v) || !v.length) continue;
      e.b = packVector(v);
      delete e.v;
      delete e.embedding;
    }
  }

  /** How many usable vectors an index holds — for the settings readout. */
  async indexSize(path) {
    // Our own index is already in memory; reading a big file again for a
    // number on a settings screen took seconds.
    if (!path || normalizePath(path) === this.cachePath()) {
      try { return Object.values(await this.loadEmbeddings()).filter((e) => VaultBridge.hasVector(e)).length; }
      catch { return 0; }
    }
    try {
      const p = normalizePath(path || this.cachePath());
      if (!(await this.app.vault.adapter.exists(p))) return 0;
      const j = JSON.parse((await this.app.vault.adapter.read(p)) || "{}");
      return Object.values(j).filter((e) => VaultBridge.hasVector(e)).length;
    } catch { return 0; }
  }

  /* Throws on purpose. A swallowed write is the worst failure this file has:
     the run looks like it worked, the count never moves, and the only way to
     find out is to read the console. Let the caller say so out loud. */
  /*
     Built in pieces rather than with one JSON.stringify. A vault of twenty-five
     thousand notes makes a string of several hundred megabytes, and JavaScript
     refuses to hold one past about five hundred — that refusal arrives as
     "Invalid string length" and used to stop indexing partway through, with no
     hint that the ceiling was in the engine and not in the provider.

     Written beside the real file and renamed at the end, so a crash halfway
     through cannot leave a truncated index where a working one used to be.
  */
  async saveEmbeddings() { return this.embQueue(() => this.writeEmbeddings()); }

  async writeEmbeddings() {
    const a = this.app.vault.adapter;
    const p = this.cachePath();
    const tmp = p + ".part";
    const emb = this._emb || {};
    const keys = Object.keys(emb);

    let buf = "{";
    let started = false;
    const flush = async (force) => {
      if (!force && buf.length < 4 * 1024 * 1024) return;
      if (started) await a.append(tmp, buf);
      else { await a.write(tmp, buf); started = true; }
      buf = "";
    };

    for (let i = 0; i < keys.length; i++) {
      buf += (i ? "," : "") + JSON.stringify(keys[i]) + ":" + JSON.stringify(emb[keys[i]]);
      await flush(false);
    }
    buf += "}";
    await flush(true);

    if (await a.exists(p)) await a.remove(p);
    await a.rename(tmp, p);
    // Everything the log held is in the file now.
    if (await a.exists(this.logPath())) await a.remove(this.logPath());
    this._embLogLines = 0;
  }

  /** An index this plugin did not create is never written to. */
  get indexIsBorrowed() { return !!this.s.embedIndexPath; }

  /**
   * Made with one model while another is chosen now.
   *
   * Two models put the same note in two different places, so such an index
   * finds nothing sensible: it is not searched and not added to until it is
   * rebuilt — or the old model is chosen again, which costs nothing.
   * A borrowed file does not say who made it; its vectors are measured instead.
   */
  staleIndex(cache) {
    if (this.indexIsBorrowed || !this.s.embedMadeBy) return false;
    if (sameEmbedModel(this.s.embedMadeBy, embedTarget(this.s).model)) return false;
    return Object.values(cache || {}).some((e) => VaultBridge.hasVector(e));
  }

  async indexIsStale() {
    try { return this.staleIndex(await this.loadEmbeddings()); } catch { return false; }
  }

  /** Notes that have no vector yet, or whose vector is older than the file. */
  /**
   * Folders left out of the index.
   *
   * Weaker than private, and deliberately so: these notes can still be read
   * when you ask for them by name. They are simply not swept up wholesale and
   * sent away one by one, which is what indexing is. Useful for a big archive
   * you don't want to pay to embed as much as for anything delicate.
   */
  noIndexList() {
    return String(this.s.noIndexFolders || "")
      .split("\n").map((x) => x.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean);
  }

  indexable(path) {
    const list = this.noIndexList();
    if (!list.length) return true;
    const p = String(path || "");
    return !list.some((f) => p === f || p.startsWith(f + "/"));
  }

  pendingEmbeddings(cache, only = null) {
    return this.files().filter((f) => (!only || only.has(f.path)) && this.indexable(f.path)).filter((f) => {
      const e = cache[f.path];
      if (!e) return true;
      if (e.mtime !== f.stat.mtime) return true;
      // An entry that is neither a vector nor a deliberate skip is unusable.
      return !VaultBridge.hasVector(e) && !e.skip;
    });
  }

  /** How many notes are waiting to be embedded — for the settings readout. */
  async pendingCount() {
    try { return this.pendingEmbeddings(await this.loadEmbeddings()).length; }
    catch { return 0; }
  }

  /**
   * Embed everything new or changed, leaving everything else alone.
   *
   * This works on a borrowed index too, which it did not used to. Refusing
   * outright was the safe reading of "don't break the script that owns this
   * file", but it left no way to pick up notes written since — the index just
   * quietly went stale and the assistant stopped finding recent thinking.
   *
   * Nothing is rewritten or deleted here: entries already in the file are
   * never touched, and missing notes are added in BOTH shapes — `v` for this
   * plugin and `embedding` for the vault scripts — so whichever tool reads the
   * file next finds what it expects.
   *
   * Returns a tally rather than a bare count. "Indexing finished" over a run
   * where every single request failed is the exact lie this whole method used
   * to tell: the failures went to the console, the button kept offering the
   * same notes, and nothing on screen ever explained why.
   */
  async buildEmbeddings(onProgress, shouldStop, { only = null, compact = !only } = {}) {
    const borrowed = this.indexIsBorrowed;
    const cache = await this.loadEmbeddings();
    const log = [];

    // Only prune when the file is ours. In a borrowed index a path we cannot
    // see may simply be outside our scope, and dropping it would silently
    // destroy work another tool paid for.
    if (!borrowed && !only) {
      const live = new Set(this.files().map((f) => f.path));
      for (const p of Object.keys(cache)) if (!live.has(p)) { delete cache[p]; log.push({ k: p, d: 1 }); }
    }

    const todo = this.pendingEmbeddings(cache, only);
    const tally = { done: 0, total: todo.length, embedded: 0, skipped: 0, failed: 0, error: "", stopped: false };

    // One service and one model for the whole pass, whatever is chosen meanwhile.
    const target = embedTarget(this.s);
    const known = Object.values(cache).find((e) => VaultBridge.hasVector(e));
    const dim = known ? VaultBridge.vectorOf(known).length : 0;
    // Written down before the first request, not after the last: a pass cut
    // short must not leave its vectors under the name of the previous model.
    if (!borrowed && !known && todo.length && this.s.embedMadeBy !== target.model) {
      this.s.embedMadeBy = target.model;
      await this.plugin.saveSettings();
    }
    /* Vectors of another length mean another model. In our own file they would
       be compared as if they meant the same; in a borrowed one they would break
       the search of the script it belongs to. */
    const foreign = (v) => {
      if (!dim || v.length === dim) return false;
      tally.stopped = true;
      tally.foreign = true;
      tally.error = t("The index was made with another model: {0} numbers per note in it, {1} from the one chosen now. Rebuild the index or choose the old model again.", dim, v.length);
      return true;
    };

    /* Sixteen notes to a request, three requests at a time. One note per
       request, one after another, was twenty thousand round trips for a big
       vault — an evening, with the window looking frozen the whole time. */
    const MAX_ITEMS = 16;
    const MAX_CHARS = 48000;
    const WORKERS = 3;
    let next = 0;
    let streak = 0;

    const entryFor = (item, v) => {
      const entry = { mtime: item.mtime, title: item.f.basename };
      if (borrowed) {
        // Someone else's file keeps someone else's shape: plain numbers,
        // and written twice — see above. The duplicate costs disk, not
        // correctness, and only for notes this plugin added.
        entry.v = v;
        entry.embedding = v;
      } else {
        // Our own file packs the vector; see packVector for why.
        entry.b = packVector(v);
      }
      return entry;
    };

    // Files are read as the batches need them, not all up front: twenty
    // thousand notes held in memory at once is a few hundred megabytes.
    const take = async () => {
      const batch = [];
      let chars = 0;
      while (next < todo.length && batch.length < MAX_ITEMS && chars < MAX_CHARS) {
        const f = todo[next++];
        let body;
        try { body = stripMarkdown(await this.app.vault.cachedRead(f)); }
        catch (e) { tally.failed++; tally.done++; if (!tally.error) tally.error = e.message; continue; }
        // A near-empty note has no meaning to embed; its vector would be
        // noise that matches everything.
        if (body.replace(/\s/g, "").length < 80) {
          cache[f.path] = { mtime: f.stat.mtime, skip: true };
          log.push({ k: f.path, e: cache[f.path] });
          tally.skipped++;
          tally.done++;
          continue;
        }
        const text = f.basename + "\n" + body.slice(0, 8000);
        batch.push({ f, text, mtime: f.stat.mtime });
        chars += text.length;
      }
      return batch;
    };

    const keep = (item, v) => {
      cache[item.f.path] = entryFor(item, v);
      log.push({ k: item.f.path, e: cache[item.f.path] });
      tally.embedded++;
    };

    const worker = async () => {
      while (!tally.stopped) {
        if (shouldStop && shouldStop()) { tally.stopped = true; break; }
        const batch = await take();
        if (!batch.length) { if (next >= todo.length) break; continue; }
        let vectors = null;
        try { vectors = await this.plugin.ai.embedMany(batch.map((x) => x.text), target); }
        catch { vectors = null; }
        if (vectors) {
          if (foreign(vectors[0])) tally.failed += batch.length;
          else { batch.forEach((x, k) => keep(x, vectors[k])); streak = 0; }
        } else {
          // One by one, so that one bad note does not sink fifteen good ones.
          for (const x of batch) {
            try {
              const v = await this.plugin.ai.embed(x.text, target);
              if (foreign(v)) { tally.failed++; break; }
              keep(x, v);
              streak = 0;
            } catch (e) {
              tally.failed++;
              streak++;
              if (!tally.error) tally.error = e.message;
              console.warn("[Elton AI] embed failed", x.f.path, e.message);
            }
            // A provider that has said no five times running will say no two
            // thousand times running. Stop and report instead of spending the
            // next twenty minutes proving it.
            if (streak >= 5) { tally.stopped = true; break; }
          }
        }
        tally.done += batch.length;
        if (onProgress) onProgress(tally.done, todo.length);
        if (log.length) await this.appendEmbedLog(log.splice(0));
      }
    };

    await Promise.all(Array.from({ length: WORKERS }, worker));
    if (log.length) await this.appendEmbedLog(log.splice(0));
    if (onProgress) onProgress(tally.done, todo.length);

    // Folded into the index once, at the end of a full pass — or when the log
    // has grown long enough that reading it at startup starts to show.
    if (compact || (this._embLogLines || 0) > 3000) await this.saveEmbeddings();
    return tally;
  }

  /** A renamed note keeps its vector — nothing about its meaning changed. */
  async renameEmbedding(from, to) {
    if (this.indexIsBorrowed) return;
    const cache = await this.loadEmbeddings();
    const e = cache[from];
    if (!e) return;
    delete cache[from];
    cache[to] = e;
    await this.appendEmbedLog([{ k: from, d: 1 }, { k: to, e }]);
  }

  async dropEmbedding(path) {
    if (this.indexIsBorrowed) return;
    const cache = await this.loadEmbeddings();
    if (!cache[path]) return;
    delete cache[path];
    await this.appendEmbedLog([{ k: path, d: 1 }]);
  }

  /** How much is left and how long it will take, for the screens that ask. */
  async indexEstimate() {
    const todo = this.pendingEmbeddings(await this.loadEmbeddings());
    let chars = 0;
    for (const f of todo) chars += Math.min(8000, (f.stat && f.stat.size) || 0);
    /* Measured through the proxy: three parallel requests of sixteen short
       notes take about a second; of sixteen long ones (6000 characters) about
       three. So both the count and the amount of text set the pace. */
    const seconds = Math.max(todo.length / 40, chars / 100000);
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return { notes: todo.length, tokens: Math.round(chars / 3.5), minutes };
  }

  /** `loud`: say why the question itself was refused, for whoever is testing it. */
  async semanticSearch(query, limit = 8, { loud = false } = {}) {
    const cache = await this.loadEmbeddings();
    if (this.staleIndex(cache)) return [];
    const entries = [];
    for (const [path, e] of Object.entries(cache)) {
      const v = VaultBridge.vectorOf(e);
      // A borrowed index covers the whole vault; the scope setting still
      // applies, so filter it here rather than trusting the file.
      if (v && this.inScope(path)) entries.push({ path, title: e.title, v });
    }
    if (!entries.length) return [];
    let qv;
    try { qv = await this.plugin.ai.embed(query); } catch (e) { if (loud) throw e; return []; }
    // Vectors from another tool may come from a different model. Comparing
    // across dimensions is meaningless, so say so instead of ranking noise.
    const dim = entries[0].v.length;
    if (qv.length !== dim) {
      console.warn(`[Elton AI] the index holds ${dim}-dimension vectors but the embedding model returns ${qv.length} — falling back to word search`);
      return [];
    }
    return entries
      .map((e) => ({ path: e.path, title: e.title, score: cosine(qv, e.v) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /** Keyword always; meaning too when enabled. Merged, best rank wins. */
  async search(query, limit = 6) {
    const kw = await this.keywordSearch(query, limit * 2);
    let sem = [];
    if (this.s.semanticSearch) {
      try { sem = await this.semanticSearch(query, limit * 2); } catch {}
    }
    const merged = new Map();
    // Reciprocal-rank fusion: it combines two scores that aren't on the same
    // scale without needing either to be normalised.
    const add = (list, weight) => list.forEach((r, i) => {
      const cur = merged.get(r.path) || { path: r.path, title: r.title, score: 0 };
      cur.score += weight / (i + 2);
      merged.set(r.path, cur);
    });
    add(kw, 1);
    add(sem, 1);
    return [...merged.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /* ── glob + text search ─────────────────────────────────── */
  /**
   * A pattern as a model writes it, made to behave.
   * Two shapes used to silently return nothing: a bare "*name*" only ever
   * matched the vault root because one star does not cross "/", and
   * "[Nn]ame" is a regex class rather than a glob.
   */
  static normalizeGlob(pattern) {
    let p = String(pattern || "").replace(/^\/+/, "");
    if (!p) return "**/*";
    if (!p.includes("/") && !p.startsWith("**")) p = "**/" + p;
    return p;
  }

  static globToRegex(pattern) {
    const p = VaultBridge.normalizeGlob(pattern);
    const esc = (c) => c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    let re = "";
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (c === "*") {
        if (p[i + 1] === "*") { re += ".*"; i++; if (p[i + 1] === "/") i++; }
        else re += "[^/]*";
      } else if (c === "?") re += "[^/]";
      else if (c === "[") {
        const end = p.indexOf("]", i + 1);
        if (end === -1) { re += esc(c); continue; }
        let cls = p.slice(i + 1, end);
        if (cls.startsWith("!")) cls = "^" + cls.slice(1);
        re += "[" + cls + "]";
        i = end;
      } else re += esc(c);
    }
    return new RegExp("^" + re + "$", "i");
  }

  listByGlob(pattern, limit = 100) {
    const re = VaultBridge.globToRegex(pattern);
    return this.files().filter((f) => re.test(f.path)).slice(0, limit);
  }

  /** Literal or regex text search across notes, with line numbers. */
  async grep(query, glob, max = 40) {
    let re;
    try { re = new RegExp(query, "i"); }
    catch { re = new RegExp(String(query).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); }
    const gre = glob ? VaultBridge.globToRegex(glob) : null;
    const hits = [];
    for (const f of this.files()) {
      if (hits.length >= max) break;
      if (gre && !gre.test(f.path)) continue;
      let text;
      try { text = await this.app.vault.cachedRead(f); } catch { continue; }
      const lines = text.split("\n");
      for (let i = 0; i < lines.length && hits.length < max; i++) {
        if (re.test(lines[i])) hits.push({ path: f.path, line: i + 1, text: lines[i].trim().slice(0, 200) });
      }
    }
    return hits;
  }

  /** A folder as a person names it → the real path. */
  folder(spoken) {
    return resolveFolder(this.app, spoken, (p) => this.inScope(p));
  }

  /* ── reads ──────────────────────────────────────────────── */
  /**
   * A note, exactly as it is written.
   *
   * This used to run the text through `stripMarkdown` first, and that one line
   * made the assistant unable to edit anything. Editing works by quoting a
   * piece of the note back and asking for it to be replaced — but what it had
   * been shown was the note with the links, the bold, the headings and the
   * properties taken out. The quote never matched the file, every edit was
   * refused, and the assistant fell back to explaining to the user what they
   * should do by hand. Which is exactly what it looked like from outside:
   * "it copied the tasks but did not delete them, and gave me advice".
   *
   * Stripping still belongs in search snippets and in the embedding index,
   * where nobody has to match the text again afterwards. Not here.
   */
  async read(file, maxChars = 6000) {
    const raw = await this.app.vault.cachedRead(file);
    return raw.length > maxChars ? raw.slice(0, maxChars) + "\n…" : raw;
  }

  async snippet(file, query, len = 400) {
    const body = stripMarkdown(await this.app.vault.cachedRead(file));
    const words = tokenize(query);
    const low = body.toLowerCase();
    let at = -1;
    for (const w of words) { const i = low.indexOf(w); if (i >= 0) { at = i; break; } }
    if (at < 0) return body.slice(0, len);
    const start = Math.max(0, at - Math.floor(len / 3));
    return (start ? "…" : "") + body.slice(start, start + len) + "…";
  }

  /* ── writes ─────────────────────────────────────────────── */
  async ensureFolder(path) {
    const p = normalizePath(path);
    if (!p || p === "/") return;
    if (!this.app.vault.getAbstractFileByPath(p)) {
      try { await this.app.vault.createFolder(p); } catch {}
    }
  }

  async createNote(title, content, folder) {
    // The model passes a folder the way the user said it; map it onto a
    // real one, and fall back to the configured default.
    const asked = folder ? this.folder(folder) : null;
    const dir = normalizePath(asked || (folder ? folder : "") || this.s.newNoteFolder || "");
    if (dir) await this.ensureFolder(dir);
    let base = safeTitle(title);
    let path = normalizePath((dir ? dir + "/" : "") + base + ".md");
    let n = 2;
    while (this.app.vault.getAbstractFileByPath(path)) {
      path = normalizePath((dir ? dir + "/" : "") + base + " " + n++ + ".md");
    }
    if (!this.inScope(path)) throw new Error("out-of-scope");
    const body = dropNumberTags(String(content || ""));
    const f = await this.app.vault.create(path, body);
    await this.journalCreate(f, body);
    return f;
  }

  /** Every new file the assistant makes can be taken back. */
  async journalCreate(file, content) {
    const J = this.plugin.journal;
    if (!J || !file) return;
    try { await J.record("create", { path: file.path, after: content }); } catch { /* journal is a convenience */ }
  }

  /**
   * What the notes already in a folder have in common.
   *
   * A vault's conventions are not written down anywhere — that a project note
   * carries a link back to its MOC lives only in the other project notes. The
   * model cannot guess it and had no way to look, so every note it created
   * came out orphaned. This reads a handful of neighbours and reports the
   * properties they share, which is the convention, stated by the vault itself
   * rather than hard-coded for one person's setup.
   */
  folderConventions(dir, sample = 8) {
    try { return this._folderConventions(dir, sample); }
    // Nothing here is worth failing a created note over: this is a hint on
    // the end of a tool result, not the result itself.
    catch { return ""; }
  }

  _folderConventions(dir, sample) {
    const folder = normalizePath(dir || "");
    if (!folder) return "";
    const near = this.files()
      .filter((f) => f.path.startsWith(folder + "/"))
      .sort((a, b) => b.stat.mtime - a.stat.mtime)
      .slice(0, sample);
    if (near.length < 2) return "";

    // Frontmatter is already parsed for every file; reading it again here
    // would mean opening eight notes to answer a question about their shape.
    const seen = new Map();
    let withFm = 0;
    for (const f of near) {
      const fm = (this.app.metadataCache.getFileCache(f) || {}).frontmatter;
      if (!fm) continue;
      withFm++;
      for (const [k, v] of Object.entries(fm)) {
        if (k === "position") continue;
        if (!seen.has(k)) seen.set(k, { n: 0, example: v });
        seen.get(k).n++;
      }
    }
    if (!withFm) return "";

    // Shared by most of them, not merely present once.
    const common = [...seen.entries()]
      .filter(([, v]) => v.n >= Math.max(2, Math.ceil(withFm * 0.6)))
      .map(([k, v]) => {
        const ex = Array.isArray(v.example) ? v.example[0] : v.example;
        const shown = typeof ex === "string" || typeof ex === "number" ? String(ex).slice(0, 60) : "";
        return shown ? `${k} (e.g. ${shown})` : k;
      });
    if (!common.length) return "";
    return `Notes in "${folder}" almost all carry these properties: ${common.join(", ")}. `
      + `Add the same ones here unless the user said otherwise — a note without them is not filed the way the rest of the folder is.`;
  }

  /* ── templates ──────────────────────────────────────────────
   *
   * A vault's note types live in its templates, and the assistant had no way
   * to know they existed: asked for a project note it invented a shape, while
   * the real one — with its properties, its headings, its links back — sat in
   * a folder it never looked in. The folder is not guessed: Obsidian's own
   * Templates plugin and Templater both record it, and either answer is the
   * truth about this vault.
   * ────────────────────────────────────────────────────────── */
  /**
   * The vault's own description of itself.
   *
   * The settings field for "what else should it know about your system" is
   * empty in almost every vault, and it is the single most valuable thing
   * anyone can fill in: without it the assistant guesses where a task goes
   * and what a folder is for. Typing it is a chore nobody does twice — and
   * a vault built from someone's template should not need it typed at all.
   *
   * So it can also live as a note called `elton-ai`, anywhere in the vault.
   * A template ships that note, and every vault made from it arrives with
   * the assistant already knowing the layout. Exact name only: a partial
   * match would happily pick up an article about the plugin.
   */
  guideNote() {
    const f = this.app.vault.getMarkdownFiles()
      .find((x) => x.basename.toLowerCase() === "elton-ai" && this.inScope(x.path));
    return f || null;
  }

  /** Its text, without the frontmatter — that is Obsidian's, not the model's. */
  /* Три тысячи знаков — примерно страница. Столько нужно, чтобы описать
     хранилище и оставить место человеку дописать своё; платится это в
     каждом запросе, поэтому больше давать незачем. */
  async readGuide(maxChars = 3500) {
    const f = this.guideNote();
    if (!f) return "";
    const raw = await this.app.vault.cachedRead(f);
    const body = raw.replace(/^---\n[\s\S]*?\n---\n?/, "").trim();
    return body.length > maxChars ? body.slice(0, maxChars) + "…" : body;
  }

  templateFolder() {
    // What the user pointed at wins over anything we can work out: a vault can
    // have templates in a folder no plugin was ever told about.
    if (this.s.templateFolder) return normalizePath(this.s.templateFolder);
    const ip = this.app.internalPlugins;
    try {
      const core = ip && ip.getPluginById ? ip.getPluginById("templates") : null;
      const dir = core && core.instance && core.instance.options && core.instance.options.folder;
      if (dir) return normalizePath(dir);
    } catch {}
    try {
      const tp = this.app.plugins && this.app.plugins.plugins && this.app.plugins.plugins["templater-obsidian"];
      const dir = tp && tp.settings && tp.settings.templates_folder;
      if (dir) return normalizePath(dir);
    } catch {}
    // Neither plugin configured — fall back to a folder actually called that.
    return resolveFolder(this.app, "templates", (p) => this.inScope(p));
  }

  /**
   * The template an ordinary note should be built on.
   *
   * Chosen the way a person would: the one whose name says it is the standard
   * one, or the only one there is. Handed to the model in the prompt rather
   * than left for it to go and find — a rule saying "read the template first"
   * is obeyed when the model thinks the note is special enough, and a note
   * about traffic signs never feels special enough. So sixteen notes about
   * traffic signs came out with no properties, no link to their MOC and no
   * buttons, in a vault where every other note has all three.
   */
  standardTemplate() {
    const set = this.s.standardTemplate;
    if (set === "-") return null;                 // deliberately switched off
    const list = this.templates();
    if (!list.length) return null;
    if (set) return list.find((f) => f.path === set || f.basename === set) || null;
    const named = list.find((f) => /стандарт|standard|default|обычн|базов|basic/i.test(f.basename));
    return named || (list.length === 1 ? list[0] : null);
  }

  /** The templates themselves, newest first. */
  templates(limit = 40) {
    const dir = this.templateFolder();
    if (!dir) return [];
    return this.app.vault.getMarkdownFiles()
      // Scope applies here too. A templates folder inside a private one is
      // still private, however sensible reading a template usually is.
      .filter((f) => f.path.startsWith(dir + "/") && this.inScope(f.path))
      .sort((a, b) => a.basename.localeCompare(b.basename))
      .slice(0, limit);
  }

  /**
   * The shape of this vault, in a paragraph.
   *
   * Built once and kept in settings, because it goes into every system prompt:
   * top-level folders with how much is in them, the templates that exist, and
   * where the daily notes live. Without it the assistant files everything in
   * the root of wherever it last looked — it genuinely had no map.
   */
  describeVault() {
    const files = this.files();
    // Obsidian's own folder list, which includes the empty ones.
    const dirs = allFolders(this.app).filter((p) => p && this.inScope(p));
    const byTop = new Map();
    for (const p of dirs) {
      if (p.includes("/")) continue;
      byTop.set(p, 0);
    }
    for (const f of files) {
      const top = f.path.includes("/") ? f.path.slice(0, f.path.indexOf("/")) : "/";
      byTop.set(top, (byTop.get(top) || 0) + 1);
    }
    const lines = [];
    lines.push(`The vault holds ${files.length} notes. Top-level folders, with how many notes are under each:`);
    for (const [name, n] of [...byTop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
      // The second level is where the actual filing happens in a PARA-style
      // vault — "2. Areas" alone tells the model nothing about where a project
      // note belongs.
      /* From the folder list, not from the notes' paths.
         Derived from paths, a folder with nothing in it does not exist — and
         the empty folder is precisely the one the user is about to ask you to
         fill. "Create the notes in Автошкола" was answered with "there is no
         such folder" while it sat in the sidebar, empty, waiting. */
      const subs = new Set();
      for (const p of dirs) {
        if (!p.startsWith(name + "/")) continue;
        const rest = p.slice(name.length + 1);
        subs.add(rest.includes("/") ? rest.slice(0, rest.indexOf("/")) : rest);
      }
      /* All of them, in order, not the first eight in whatever order the file
         list happened to be in. Eight was enough to describe the shape of a
         vault and not enough to answer "is there a folder called X" — and the
         assistant answered that question anyway, telling the user a folder he
         was looking at in the sidebar did not exist. */
      const list = [...subs].sort((a, b) => a.localeCompare(b));
      const shown = list.slice(0, 25);
      const tail = list.length
        ? ` — inside: ${shown.join(", ")}${list.length > shown.length ? ` and ${list.length - shown.length} more` : ""}`
        : "";
      lines.push(`• ${name} (${n})${tail}`);
    }

    const tpl = this.templates();
    if (tpl.length) {
      lines.push("", `Templates live in "${this.templateFolder()}". A note of a kind that has a template here MUST be built from it — read it with read_note first and follow its properties, headings and links. The templates are:`);
      for (const f of tpl) lines.push(`• ${f.basename} (${f.path})`);
    }

    const daily = this.dailyFolder();
    if (daily) lines.push("", `Daily notes are in "${daily}".`);
    return lines.join("\n");
  }

  /**
   * Show a board as a board.
   *
   * A freshly created file opens in whatever mode the workspace was last in,
   * which for a new note is markdown — so the board the assistant just built
   * arrives as a wall of headings and checkboxes, and the user has to know
   * that a menu item exists to fix it. Kanban ships a command for the switch;
   * this runs it when the open leaf is still showing text.
   */
  async showAsBoard(file) {
    await this.openNote(file);
    const leaf = this.app.workspace.getMostRecentLeaf
      ? this.app.workspace.getMostRecentLeaf() : this.app.workspace.activeLeaf;
    const type = leaf && leaf.view && leaf.view.getViewType ? leaf.view.getViewType() : "";
    if (type === "kanban") return true;
    try {
      return !!this.app.commands.executeCommandById("obsidian-kanban:toggle-kanban-view");
    } catch { return false; }
  }

  /** Is the Kanban plugin there to render a board at all? */
  kanbanReady() {
    const p = this.app.plugins;
    return !!(p && ((p.plugins && p.plugins["obsidian-kanban"])
      || (p.enabledPlugins && p.enabledPlugins.has && p.enabledPlugins.has("obsidian-kanban"))));
  }

  /**
   * A real Kanban board, not a note that looks like one.
   *
   * Asked for a board, the model wrote headings and checkboxes and left it at
   * that — which opens as ordinary text, because the board view is chosen by
   * `kanban-plugin: board` in the frontmatter and nothing else. The other two
   * things it cannot guess are that columns must be `##` headings and that the
   * trailing settings block has to hold real JSON, one list-collapse flag per
   * column. Miss any of the three and the file is a note about a board.
   */
  async createBoard(title, columns, folder, properties) {
    const cols = (Array.isArray(columns) ? columns : [])
      .map((c) => ({
        name: String((c && c.name) || "").trim(),
        cards: (Array.isArray(c && c.cards) ? c.cards : []).map((x) => String(x || "").trim()).filter(Boolean),
      }))
      .filter((c) => c.name);
    if (!cols.length) throw new Error("a board needs at least one column");

    const body = cols
      .map((c) => `## ${c.name}\n\n` + c.cards.map((x) => `- [ ] ${x}`).join("\n") + "\n")
      .join("\n");

    const settings = JSON.stringify({
      "kanban-plugin": "board",
      "list-collapse": cols.map(() => false),
    });
    // The settings live in a fenced block inside a comment, so the fence is
    // built rather than typed — a literal one here would end this file's own.
    const fence = "`".repeat(3);
    const tail = `%% kanban:settings\n${fence}\n${settings}\n${fence}\n%%`;

    /* Whatever else the vault's own board template carries.
       A board built from `kanban-plugin: board` alone renders correctly and is
       still filed wrong: in a vault whose project boards all carry a link back
       to their MOC, one without it is an orphan nothing points at. The model
       reads the template and passes those properties through here. */
    const extra = [];
    for (const [k, v] of Object.entries(properties || {})) {
      if (!k || k === "kanban-plugin") continue;
      if (Array.isArray(v)) {
        extra.push(`${k}:`);
        for (const item of v) extra.push(`  - "${String(item).replace(/"/g, '\\"')}"`);
      } else if (v != null && String(v) !== "") {
        extra.push(`${k}: ${/[:#[\]{}]/.test(String(v)) ? `"${String(v).replace(/"/g, '\\"')}"` : v}`);
      }
    }
    const front = (extra.length ? extra.join("\n") + "\n" : "") + "kanban-plugin: board";
    const text = `---\n${front}\n---\n\n${body}\n\n${tail}\n`;
    return await this.createNote(title, text, folder);
  }

  /**
   * Today's daily note, made the way Obsidian would make it.
   *
   * Creating the file ourselves produced an empty one: no template, no
   * Templater, none of the properties and buttons the user's own daily note
   * carries — a stranger in the folder. The core Daily notes plugin already
   * knows the format, the folder and the template, and running its command is
   * what lets Templater see a new file and fill it in. So the file is asked
   * for rather than written.
   *
   * Only today has a command; any other date falls back to a plain file, which
   * is the honest thing — Obsidian itself offers no way to make yesterday's.
   */
  async ensureDailyNote(when = "today") {
    const existing = this.dailyNote(when);
    if (existing) return existing;

    const today = /^(today|сегодня|)$/i.test(String(when || "").trim());
    if (today) {
      try {
        const ran = this.app.commands.executeCommandById("daily-notes");
        if (ran) {
          // The command opens the note; the file appears a tick later.
          for (let i = 0; i < 20; i++) {
            const made = this.dailyNote("today");
            if (made) return made;
            await wait(50);
          }
        }
      } catch (e) {
        console.warn("[Elton AI] the daily notes command failed:", e && e.message);
      }
    }

    const folder = this.dailyFolder();
    if (!folder) return null;
    // Named the way this vault names them, in whatever folders the format makes.
    const path = this.dailyPath(VaultBridge.dayFrom(when));
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    if (dir) await this.ensureFolder(dir);
    if (this.app.vault.getAbstractFileByPath(path)) return this.dailyNote(when);
    return await this.app.vault.create(path, "");
  }

  /** Snapshot before every write, so "undo that" is always available. */
  async remember(file) {
    try {
      const before = await this.app.vault.read(file);
      this.undoStack.push({ path: file.path, before });
      if (this.undoStack.length > 20) this.undoStack.shift();
      /* The same snapshot, on disk: the stack above dies with the window,
         and from the phone there is no window to keep it in. */
      if (this.plugin.journal) await this.plugin.journal.record("edit", { path: file.path, before });
    } catch {}
  }

  async appendToNote(file, content, heading) {
    await this.remember(file);
    const raw = await this.app.vault.read(file);
    const add = String(content || "").trim();
    if (!heading) {
      await this.app.vault.modify(file, raw.replace(/\s*$/, "") + "\n\n" + add + "\n");
      return;
    }
    // Put it under the named heading, keeping whatever follows intact.
    const lines = raw.split("\n");
    const want = String(heading).trim().toLowerCase();
    let at = -1, level = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(#{1,6})\s+(.*)$/);
      if (m && m[2].trim().toLowerCase() === want) { at = i; level = m[1].length; break; }
    }
    if (at < 0) {
      await this.app.vault.modify(file, raw.replace(/\s*$/, "") + `\n\n## ${heading}\n\n${add}\n`);
      return;
    }
    let end = lines.length;
    for (let i = at + 1; i < lines.length; i++) {
      const m = lines[i].match(/^(#{1,6})\s+/);
      if (m && m[1].length <= level) { end = i; break; }
    }
    while (end > at + 1 && !lines[end - 1].trim()) end--;
    lines.splice(end, 0, add);
    await this.app.vault.modify(file, lines.join("\n"));
  }

  /**
   * Commands whose names contain what was asked for.
   *
   * Everything the vault's other plugins can do shows up in one place: the
   * command palette. Being able to run from there is what lets the assistant
   * reach the rest of the setup — start a spaced-repetition review, open the
   * graph, insert a Templater template — without this plugin knowing anything
   * about those plugins.
   */
  findCommands(query) {
    const all = this.app.commands && this.app.commands.listCommands
      ? this.app.commands.listCommands() : [];
    const want = normalizePhrase(query);
    if (!want) return [];
    const words = want.split(" ").filter(Boolean);
    return all
      .filter((c) => {
        const name = normalizePhrase(c.name || "");
        return words.every((w) => name.includes(w));
      })
      // The shortest name containing every word is almost always the one
      // meant: "graph view" beats "open graph view in new pane".
      .sort((a, b) => String(a.name || "").length - String(b.name || "").length)
      .slice(0, 12);
  }

  runCommand(id) {
    return !!(this.app.commands && this.app.commands.executeCommandById(id));
  }

  /**
   * Move or rename a note, keeping every link to it working.
   *
   * Through `fileManager.renameFile` rather than the vault's own rename: that
   * is the call that rewrites the links in every other note pointing at this
   * one. Doing it the direct way leaves a vault full of dead wiki-links, and
   * the damage is spread across files nobody thought to look at.
   */
  async moveNote(file, target) {
    const raw = String(target || "").trim().replace(/^\/+|\/+$/g, "");
    if (!raw) throw new Error("no-target");

    // A folder, a new name, or both. "Archive" moves it and keeps the name;
    // "Archive/Old name.md" does both.
    const asFolder = this.folder(raw) || (raw.endsWith(".md") ? null : raw);
    const path = asFolder
      ? normalizePath(asFolder + "/" + file.name)
      : normalizePath(raw.endsWith(".md") ? raw : raw + ".md");

    if (path === file.path) return file;
    if (!this.inScope(path)) throw new Error("out-of-scope");
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error("exists");

    const dir = path.slice(0, path.lastIndexOf("/"));
    if (dir) await this.ensureFolder(dir);
    const from = file.path;
    await this.app.fileManager.renameFile(file, path);
    if (this.plugin.journal) {
      try { await this.plugin.journal.record("move", { path, from }); } catch { /* convenience */ }
    }
    return this.app.vault.getAbstractFileByPath(path) || file;
  }

  /** The whole file at once. Snapshotted first, like every other write. */
  async rewriteNote(file, content) {
    await this.remember(file);
    const before = await this.app.vault.read(file);
    await this.app.vault.modify(file, dropNumberTags(String(content), before));
  }

  async replaceInNote(file, find, replace) {
    await this.remember(file);
    const raw = await this.app.vault.read(file);
    if (!raw.includes(find)) throw new Error("not-found");
    await this.app.vault.modify(file, raw.split(find).join(replace));
  }

  async undo() {
    /* The journal first: it survives a restart and covers new notes and
       moves too, which the in-memory stack never did. */
    if (this.plugin.journal) {
      const r = await this.plugin.journal.undo();
      this.undoStack.pop();
      return r.ok ? r.path : null;
    }
    const last = this.undoStack.pop();
    if (!last) return null;
    const f = this.app.vault.getAbstractFileByPath(last.path);
    if (f instanceof TFile) { await this.app.vault.modify(f, last.before); return last.path; }
    return null;
  }

  /**
   * Show a note in the main editor area, never in the assistant's own pane.
   *
   * `getLeaf(false)` returns the most recently used leaf, and during a voice
   * session that is the sidebar the assistant lives in — so the note replaced
   * the reactor mid-sentence. Asking the root split for its own recent leaf
   * targets the editing area explicitly, whichever sidebar has focus.
   */
  async openNote(file, { newTab = false } = {}) {
    const ws = this.app.workspace;
    // Already open in the editing area: bring that tab forward instead of
    // opening a second copy of it.
    let shown = null;
    ws.iterateRootLeaves((l) => {
      if (!shown && l.view && l.view.file && l.view.file.path === file.path) shown = l;
    });
    if (shown) { ws.setActiveLeaf(shown, { focus: false }); return; }

    let leaf = ws.getMostRecentLeaf(ws.rootSplit);
    // An empty workspace has no leaf in the root split yet.
    if (!leaf) leaf = ws.getLeaf("tab");
    else if (newTab && leaf.view && leaf.view.getViewType() !== "empty") {
      /* "Open these in tabs": each note next to the last one. getLeaf("tab")
         makes the tab beside the ACTIVE leaf, which may be the assistant's own
         sidebar — so the editing area is made active first. */
      ws.setActiveLeaf(leaf, { focus: false });
      leaf = ws.getLeaf("tab");
    }
    await leaf.openFile(file);
    ws.setActiveLeaf(leaf, { focus: false });
  }

  /* ── the workspace ───────────────────────────────────────────
   * Reading and writing notes is only half of working alongside
   * someone. The other half is the screen: which note is in front
   * of them, what else is open, what is in the way. These four
   * methods are the whole of it, and they all confine themselves
   * to the main editor area — the assistant's own panel is never a
   * thing it can close or navigate away from.
   * ========================================================== */

  /** Tabs open in the main area, in the order they appear on screen. */
  listTabs() {
    const out = [];
    this.app.workspace.iterateRootLeaves((leaf) => {
      const view = leaf.view;
      if (!view) return;
      const file = view.file;
      out.push({
        leaf,
        title: (typeof leaf.getDisplayText === "function" ? leaf.getDisplayText() : "") || t("Untitled"),
        type: view.getViewType ? view.getViewType() : "",
        path: file && file.path ? file.path : "",
        active: leaf === this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit),
      });
    });
    return out;
  }

  /**
   * Tabs matching what the user called them. An empty query matches
   * everything, which is what "close everything" means — the caller decides
   * whether that needs confirming, not this.
   */
  matchTabs(query) {
    const tabs = this.listTabs();
    const q = String(query || "").trim().toLowerCase();
    if (!q) return tabs;
    // Exact title first: with "Проект" open next to "Проект — архив", the
    // shorter one is what was meant, and a substring match returns both.
    const exact = tabs.filter((x) => x.title.toLowerCase() === q || x.path.toLowerCase() === q);
    if (exact.length) return exact;
    return tabs.filter((x) => x.title.toLowerCase().includes(q) || x.path.toLowerCase().includes(q));
  }

  /** Close tabs, reporting what actually went. Never the assistant's own. */
  closeTabs(tabs) {
    const closed = [];
    for (const tab of tabs) {
      if (!tab.leaf || tab.type === VIEW_TYPE) continue;
      try { tab.leaf.detach(); closed.push(tab.title); } catch {}
    }
    return closed;
  }

  /**
   * A web page in the main area.
   *
   * The address arrives from the model, which read it out of a note, which
   * anyone could have written — so only ordinary web addresses are opened.
   * `javascript:` and `file:` would turn a note into a way to run something.
   */
  async openUrl(rawUrl) {
    const url = String(rawUrl || "").trim();
    let parsed;
    try { parsed = new URL(url); } catch { throw new Error(t("That isn't a valid address.")); }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(t("Only ordinary web addresses can be opened."));
    }

    const ws = this.app.workspace;
    // Web viewer is a core plugin and it can be switched off; falling back to
    // the system browser keeps the request honoured rather than refused.
    const internal = this.app.internalPlugins;
    const wv = internal && internal.getPluginById ? internal.getPluginById("webviewer") : null;
    if (!wv || !wv.enabled) {
      window.open(parsed.href, "_blank");
      return { where: "browser", url: parsed.href };
    }

    const leaf = ws.getLeaf("tab");
    await leaf.setViewState({ type: "webviewer", state: { url: parsed.href, navigate: true }, active: true });
    ws.setActiveLeaf(leaf, { focus: false });
    return { where: "obsidian", url: parsed.href };
  }

  /**
   * A note beside the current one, rather than on top of it.
   * A phone has no room for two panes — there it is an ordinary tab, which is
   * what "show me this as well" means on a screen that narrow.
   */
  async openNoteSplit(file, direction = "vertical") {
    if (isPhone()) return this.openNote(file);
    const leaf = this.app.workspace.getLeaf("split", direction);
    await leaf.openFile(file);
    this.app.workspace.setActiveLeaf(leaf, { focus: false });
  }

  /**
   * Notes changed in the last `days` days, newest first.
   *
   * The one thing the assistant had no way to ask. Every other lookup is by
   * topic or by name, and "what was I doing over the last couple of days" is
   * neither — so it went to search_notes, which is blind to time, and came
   * back with whatever matched best in the whole vault. In August it answered
   * with February and had no way to know it was wrong.
   */
  recentNotes(days = 3, limit = 60) {
    const since = Date.now() - Math.max(1, Number(days) || 3) * 86400000;
    return this.files()
      .filter((f) => f.stat.mtime >= since)
      .sort((a, b) => b.stat.mtime - a.stat.mtime)
      .slice(0, limit);
  }

  /**
   * Where the daily notes live.
   *
   * Falls back to Obsidian's own daily-notes settings when ours is empty,
   * which it is for anyone who never opened our Notes tab. The tool was
   * simply absent for them, and "what did I do yesterday" then became a
   * topic search — the same failure as above, from a blank field.
   */
  dailyFolder() {
    if (this.s.dailyFolder) return this.s.dailyFolder;
    const o = this.dailyOptions();
    return o.folder ? String(o.folder).replace(/^\/+|\/+$/g, "") : "";
  }

  /** What the vault itself says about daily notes: Periodic Notes first —
      when it is on it takes over from the core plugin — then Daily notes. */
  dailyOptions() {
    try {
      const pn = this.app.plugins && this.app.plugins.plugins && this.app.plugins.plugins["periodic-notes"];
      const d = pn && pn.settings && pn.settings.daily;
      if (d && d.enabled) return { folder: d.folder || "", format: d.format || "" };
    } catch { /* not installed */ }
    const core = this.app.internalPlugins && this.app.internalPlugins.getPluginById
      ? this.app.internalPlugins.getPluginById("daily-notes")
      : null;
    const o = (core && core.instance && core.instance.options) || {};
    return { folder: o.folder || "", format: o.format || "" };
  }

  /**
   * How daily notes are named in this vault.
   *
   * It was taken to be DD-MM-YYYY everywhere — the way one vault does it —
   * while Obsidian's own default is YYYY-MM-DD, Americans write MM-DD-YYYY
   * and plenty of people put the weekday or the month's name in. Found by
   * "same numbers in any order", 06-11 and 11-06 were the same day, and a
   * note made from the phone came out in the wrong shape.
   * The configured format wins. With none set, the notes already in the
   * folder say how they are named; with no notes, Obsidian's default.
   */
  dailyFormat() {
    const set = String(this.dailyOptions().format || "").trim();
    if (set) return set;
    if (this._dailyGuess !== undefined && this._dailyGuessAt > Date.now() - 60000) return this._dailyGuess;
    const folder = this.dailyFolder();
    const shapes = [
      ["DD-MM-YYYY", /^\d{2}-\d{2}-\d{4}$/], ["YYYY-MM-DD", /^\d{4}-\d{2}-\d{2}$/],
      ["DD.MM.YYYY", /^\d{2}\.\d{2}\.\d{4}$/], ["YYYY.MM.DD", /^\d{4}\.\d{2}\.\d{2}$/],
      ["YYYYMMDD", /^\d{8}$/], ["DD_MM_YYYY", /^\d{2}_\d{2}_\d{4}$/],
    ];
    const count = new Map();
    if (folder) {
      for (const f of this.app.vault.getMarkdownFiles()) {
        if (!f.path.startsWith(folder + "/")) continue;
        const hit = shapes.find(([, re]) => re.test(f.basename));
        if (hit) count.set(hit[0], (count.get(hit[0]) || 0) + 1);
      }
    }
    const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    this._dailyGuess = best ? best[0] : "YYYY-MM-DD";
    this._dailyGuessAt = Date.now();
    return this._dailyGuess;
  }

  /** The vault path a daily note for `d` has, or would have. The format may
      hold folders of its own — "YYYY/MM/YYYY-MM-DD" is common. */
  dailyPath(d) {
    const folder = this.dailyFolder();
    const name = formatDay(d, this.dailyFormat());
    return normalizePath((folder ? folder + "/" : "") + name + ".md");
  }

  /** "today", "yesterday", "tomorrow" or a date in any usual order → a Date. */
  static dayFrom(when) {
    const d = new Date();
    const w = String(when || "").toLowerCase().trim();
    let m;
    if (/позавчера|day before/.test(w)) d.setDate(d.getDate() - 2);
    else if (/вчера|yesterday/.test(w)) d.setDate(d.getDate() - 1);
    else if (/послезавтра|day after/.test(w)) d.setDate(d.getDate() + 2);
    else if (/завтра|tomorrow/.test(w)) d.setDate(d.getDate() + 1);
    else if ((m = w.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/))) d.setFullYear(+m[1], +m[2] - 1, +m[3]);
    else if ((m = w.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/))) d.setFullYear(+m[3], +m[2] - 1, +m[1]);
    return d;
  }

  dailyNote(when) {
    const folder = this.dailyFolder();
    if (!folder) return null;
    const d = VaultBridge.dayFrom(when);
    // Every other way into a note goes through `files()` or `resolve()`, both
    // of which check the scope. This one reached for a path directly and so
    // was the one hole in it: a daily-notes folder marked private, or outside
    // the working scope, was read anyway.
    const direct = this.app.vault.getAbstractFileByPath(this.dailyPath(d));
    if (direct instanceof TFile) return this.inScope(direct.path) ? direct : null;
    /* Notes made before the format was changed, or by hand: the date at the
       start of the name, day-first or year-first — never "the same numbers
       in any order", which made 6 November and 11 June the same day. */
    const p = (n) => String(n).padStart(2, "0");
    const y = String(d.getFullYear()), mo = p(d.getMonth() + 1), da = p(d.getDate());
    const lead = new RegExp(`^(?:${da}[-._ ]${mo}[-._ ]${y}|${y}[-._ ]?${mo}[-._ ]?${da})(?!\\d)`);
    return this.app.vault.getMarkdownFiles().find((f) =>
      f.path.startsWith(folder + "/") && this.inScope(f.path) && lead.test(f.basename)) || null;
  }

  /**
   * Every daily note between two dates, oldest first, one entry per day —
   * `file` is null for a day without a note. Capped at 366 days.
   *
   * "All my thoughts for November" used to go through recent_notes: the 30
   * files changed most recently, which in a living vault are today's and
   * yesterday's. The 1st to the 12th never made the list, and the answer
   * covered two days of a month.
   */
  dailyNotesBetween(from, to) {
    let a = VaultBridge.dayFrom(from || "today"), b = VaultBridge.dayFrom(to || "today");
    a.setHours(12, 0, 0, 0); b.setHours(12, 0, 0, 0);
    if (a > b) [a, b] = [b, a];
    const out = [];
    for (let d = new Date(a), i = 0; d <= b && i < 366; d.setDate(d.getDate() + 1), i++) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      out.push({ date: key, file: this.dailyNote(key) });
    }
    return out;
  }

  /**
   * The text under one heading — "Мысли", "Thoughts", "Plans" — down to the
   * next heading of the same level or higher. Matched loosely, so "мысль"
   * finds "# Мысли" and "plan" finds "## My plans for the day:". Several
   * matching headings are joined. Empty when there is none.
   */
  static sectionOf(text, name) {
    const norm = (x) => String(x || "").toLowerCase().replace(/^#+\s*/, "").replace(/[:：.!?\s]+$/, "").trim();
    const want = norm(name);
    if (!want) return String(text || "");
    const stem = want.length > 4 ? want.slice(0, Math.max(4, want.length - 2)) : want;
    const out = [];
    let level = 0;
    for (const line of String(text || "").split("\n")) {
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        if (level && h[1].length <= level) level = 0;
        if (!level && norm(h[2]).includes(stem)) { level = h[1].length; continue; }
      }
      if (level) out.push(line);
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
}

/* ============================================================
 *  The indexing run, owned by the plugin rather than by a window.
 *
 *  Started from the settings it used to live and die with that window's
 *  closure: close the settings and the progress was invisible, open them
 *  again and the button offered to start a second run on top of the first.
 *  Now there is one run, the status bar shows it, and any screen that cares
 *  — settings, the welcome — listens to the same one.
 *
 *  It also keeps the index current on its own: a note written or changed is
 *  added a minute after the typing stops, a rename keeps its vector, a delete
 *  drops it. Only once someone has built an index — the first pass costs
 *  money and is theirs to start.
 * ========================================================== */
class IndexRunner {
  constructor(plugin) {
    this.plugin = plugin;
    this.running = false;
    this.quiet = false;
    this.done = 0;
    this.total = 0;
    this.stopFlag = false;
    this.last = null;
    this.listeners = new Set();
    this.queue = new Set();
    this.timer = null;
    this.bar = null;
  }

  get s() { return this.plugin.settings; }
  get auto() { return !!this.s.semanticSearch && this.s.autoIndex !== false; }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  emit() {
    for (const fn of [...this.listeners]) { try { fn(this); } catch { /* a closed screen */ } }
    this.paint();
  }

  paint() {
    if (!this.bar) return;
    const show = this.running && !this.quiet;
    this.bar.style.display = show ? "" : "none";
    if (show) this.bar.textContent = "🧠 " + (this.total ? t("Indexing… {0}/{1}", this.done, this.total) : t("Indexing…"));
  }

  stop() { if (this.running) this.stopFlag = true; }

  /**
   * Throw the index away and make it again.
   *
   * One request goes first. If the service refuses it — a wrong model, a key
   * that does not fit — the index someone has paid for stays where it is.
   */
  async rebuild() {
    if (this.running || this.trying) return null;
    const failed = (e, more) => {
      this.last = Object.assign({ done: 0, total: 0, embedded: 0, skipped: 0, failed: 1, error: e.message, stopped: true }, more);
      this.emit();
      return this.last;
    };
    this.trying = true;
    try { await this.plugin.ai.embed("test"); }
    catch (e) { return failed(e); }
    finally { this.trying = false; }
    const V = this.plugin.vault;
    try {
      V._emb = {};
      V._embFrom = V.cachePath();
      await V.saveEmbeddings();
    } catch (e) {
      V._emb = null;            // what is on the disk is still the old one
      return failed(e, { saveError: true });
    }
    return this.run();
  }

  async run({ only = null, quiet = false, compact } = {}) {
    if (this.running) return null;
    this.running = true;
    this.quiet = quiet;
    this.stopFlag = false;
    this.done = 0;
    this.total = 0;
    this.emit();
    let r;
    try {
      r = await this.plugin.vault.buildEmbeddings(
        (done, total) => { this.done = done; this.total = total; this.emit(); },
        () => this.stopFlag,
        compact === undefined ? { only } : { only, compact });
    } catch (e) {
      // The index file itself could not be written — which used to be
      // swallowed and looked like a successful pass.
      r = { done: 0, total: 0, embedded: 0, skipped: 0, failed: 1, error: e.message, stopped: true, saveError: true };
    } finally {
      this.running = false;
    }
    this.last = r;
    this.emit();
    if (!quiet) {
      // Say what the pass actually did. A run that embedded nothing at all
      // is the interesting case, and it used to look exactly like a run
      // that embedded everything.
      const parts = [];
      if (r.embedded) parts.push(t("{0} added", r.embedded));
      if (r.skipped) parts.push(t("{0} too short to be worth a vector", r.skipped));
      if (r.failed) parts.push(t("{0} failed", r.failed));
      new Notice(r.saveError ? t("The index could not be saved: {0}", r.error)
        : (parts.length ? parts.join(" · ") : t("Nothing left to index")), 8000);
    }
    return r;
  }

  touch(path) {
    if (!this.auto || !/\.md$/i.test(String(path || ""))) return;
    this.queue.add(path);
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush().catch(() => {}), 60000);
  }

  async flush() {
    if (!this.queue.size || !this.auto) { this.queue.clear(); return; }
    if (this.running) { this.timer = window.setTimeout(() => this.flush().catch(() => {}), 60000); return; }
    const cache = await this.plugin.vault.loadEmbeddings();
    if (!Object.keys(cache).length || this.plugin.vault.staleIndex(cache)) { this.queue.clear(); return; }
    // A sync dropping thousands of notes at once is not "the note I just
    // edited"; that is a job for the button, where the cost is shown.
    if (this.queue.size > 300) { this.queue.clear(); return; }
    const only = new Set(this.queue);
    this.queue.clear();
    await this.run({ only, quiet: true });
  }

  /** At startup: whatever was written while Obsidian was closed. */
  async catchUp() {
    if (!this.auto || this.running) return;
    const V = this.plugin.vault;
    const cache = await V.loadEmbeddings();
    if (!Object.keys(cache).length || V.staleIndex(cache)) return;
    const pending = V.pendingEmbeddings(cache).length;
    if (pending && pending <= 300) await this.run({ quiet: true, compact: false });
  }

  dispose() { window.clearTimeout(this.timer); this.stop(); }
}
