/* ============================================================
 *  Answers through your own subscription, and the vault as an
 *  MCP server (5.0)
 *
 *  Two things that share one piece — a small MCP server inside the
 *  plugin that offers its own tools (search, read, write from
 *  templates, daily notes, undo) and nothing else:
 *
 *  1. Claude Code or Codex answers in the panel instead of an API
 *     model. The plugin starts the program the person installed and
 *     signed in to themselves, unmodified, and points it at this
 *     server with its own tools switched off. So the access levels,
 *     private folders, confirmations and the edit history hold
 *     exactly as with any other model — a tool that is off does not
 *     exist for it, and there is no file system or shell to go
 *     around them.
 *
 *  2. The same server, opened to the agents a person already uses:
 *     Claude Code, Codex or any MCP client on this computer reaches
 *     the vault through Elton AI, with the same rules.
 *
 *  What the rules allow (read 2026-12-11):
 *  - Anthropic, code.claude.com/docs/en/legal-and-compliance: a third
 *    party may not offer Claude.ai login or route requests through
 *    plan credentials, nor touch the tokens; it does not prevent «an
 *    end user from signing in to the unmodified Claude Code binary
 *    with their own Claude subscription». The binary must not be
 *    modified; nobody may resell or intermediate usage. The plugin
 *    never sees a token, charges nothing, and starts the user's own
 *    `claude` under their own sign-in.
 *  - OpenAI: Codex's ChatGPT sign-in may be used by local and
 *    open-source apps; paid or hosted ones go through the partner
 *    programme. This plugin is free, open-source and local.
 *  - Naming: «runs Claude Code» in plain text is fine; the product's
 *    name must not become the name of a feature here.
 *
 *  Desktop only: a phone cannot start programs.
 * ========================================================== */

const ENGINE_IDS = ["claude", "codex"];
const ENGINE_LABELS = { claude: "Claude Code", codex: "Codex" };
const ENGINE_INSTALL = {
  claude: "https://code.claude.com/docs/en/setup",
  codex: "https://developers.openai.com/codex/cli",
};
const ENGINE_LOGIN = { claude: "claude", codex: "codex login" };
const MCP_PORT = 27271;
const MCP_NAME = "elton-vault";
const MCP_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const ENGINE_TIMEOUT = 5 * 60e3;
const MCP_MAX_BODY = 4e6;

/** Node's own modules, where there are any: Obsidian on a computer has them, a phone does not. */
function nodeRequire(name) {
  /* Through window.require: the desktop app gives plugins Node's modules
     there, and a phone has no such thing — the null it gets is the answer. */
  try {
    const req = typeof window !== "undefined" ? window.require : null;
    return typeof req === "function" ? req(name) : null;
  } catch { return null; }
}

function enginesAvailable() {
  return !!(Platform && Platform.isDesktopApp) && !!nodeRequire("child_process") && !!nodeRequire("http");
}

/** The engine that answers, or "" for the API model from the AI tab. */
function engineOf(s) {
  const e = s && s.engine;
  return ENGINE_IDS.includes(e) && enginesAvailable() ? e : "";
}

/** One factory for every place that runs the assistant: panel, phone, Telegram, automations. */
function makeAgent(plugin) {
  const e = engineOf(plugin.settings);
  return e ? new CliAgent(plugin, e) : new Agent(plugin);
}

function randomToken() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Does the agent bring its own web search, and may it use it? */
function nativeWeb(s) { return !!s.webSearch; }

/** The plugin's tools in MCP's shape. Settings decide which exist, as for any model. */
function mcpTools(s, plugin, { native = false } = {}) {
  return buildTools(s, plugin)
    // The agent's own web search is better than a second one through a
    // proxy it may not even have a key for.
    .filter((x) => !(native && x.function.name === "search_web"))
    .map((x) => ({ name: x.function.name, description: x.function.description, inputSchema: x.function.parameters }));
}

/* ── the server ───────────────────────────────────────────── */

class VaultMcpServer {
  constructor(plugin) {
    this.plugin = plugin;
    this.server = null;
    this.port = 0;
    // One short-lived token per answer being written: the tools it calls
    // report into that answer's panel and ask that panel to confirm.
    this.runs = new Map();
    this._starting = null;
  }

  get cfg() { return this.plugin.settings.mcp; }

  url(token) { return `http://127.0.0.1:${this.port || this.cfg.port || MCP_PORT}/mcp/${token}`; }

  externalUrl() { return this.cfg.token ? this.url(this.cfg.token) : ""; }

  running() { return !!this.server; }

  async ensure() {
    if (this.server) return this.port;
    if (this._starting) return this._starting;
    const http = nodeRequire("http");
    if (!http) throw new Error(t("This works only on a computer."));
    this._starting = new Promise((resolve, reject) => {
      const want = Number(this.cfg.port) || MCP_PORT;
      const tryPort = (p, left) => {
        const srv = http.createServer((req, res) => { this.handle(req, res).catch((e) => this.fail(res, 500, e)); });
        srv.once("error", (e) => {
          if (e && e.code === "EADDRINUSE" && left > 0) tryPort(p + 1, left - 1);
          else reject(e);
        });
        // 127.0.0.1 only: nothing on the network can reach it, only programs on this computer.
        srv.listen(p, "127.0.0.1", () => { this.server = srv; this.port = p; resolve(p); });
      };
      tryPort(want, 9);
    });
    try { return await this._starting; } finally { this._starting = null; }
  }

  stop() {
    if (this.server) { try { this.server.close(); } catch {} }
    this.server = null;
    this.port = 0;
  }

  /** Follow the switch: open for outside agents, or only while an answer runs. */
  async sync() {
    if (this.cfg.serve && enginesAvailable()) {
      if (!this.cfg.token) { this.cfg.token = randomToken(); await this.plugin.saveSettings(); }
      await this.ensure();
    } else if (!this.runs.size) this.stop();
  }

  register(ctx) {
    const token = randomToken();
    this.runs.set(token, ctx);
    return token;
  }

  unregister(token) {
    this.runs.delete(token);
    if (!this.runs.size && !this.cfg.serve && !engineOf(this.plugin.settings)) this.stop();
  }

  fail(res, code, e) {
    try {
      if (!res.headersSent) res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(e ? String((e && e.message) || e) : "");
    } catch {}
  }

  send(res, id, result, error) {
    const body = JSON.stringify(error ? { jsonrpc: "2.0", id, error } : { jsonrpc: "2.0", id, result });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(body);
  }

  /** The context a token stands for, or null. */
  contextFor(token) {
    if (!token) return null;
    const run = this.runs.get(token);
    if (run) return run;
    if (this.cfg.serve && this.cfg.token && token === this.cfg.token) return { external: true };
    return null;
  }

  async handle(req, res) {
    /* A page in a browser could post to 127.0.0.1 too. It would need the
       token, but there is no reason to let it try: agents on this computer
       send no Origin, browsers always do. */
    if (req.headers.origin) return this.fail(res, 403);
    const path = String(req.url || "").split("?")[0];
    const m = path.match(/^\/mcp(?:\/([a-f0-9]{16,128}))?\/?$/);
    if (!m) return this.fail(res, 404);
    const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const ctx = this.contextFor(m[1] || bearer);
    if (!ctx) return this.fail(res, 401);
    // No server-sent stream: every answer comes back in the reply to its POST.
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); return res.end(); }

    const body = await new Promise((resolve, reject) => {
      let size = 0;
      const parts = [];
      req.on("data", (c) => {
        size += c.length;
        if (size > MCP_MAX_BODY) { reject(new Error("too large")); req.destroy(); return; }
        parts.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
      req.on("error", reject);
    });
    let msg;
    try { msg = JSON.parse(body); } catch { return this.fail(res, 400, "not JSON"); }
    if (Array.isArray(msg)) return this.fail(res, 400, "batches are not supported");
    if (!msg || msg.id === undefined || msg.id === null) { res.writeHead(202); return res.end(); }
    const out = await this.dispatch(msg, ctx);
    return this.send(res, msg.id, out.result, out.error);
  }

  /** One JSON-RPC request → { result } or { error }. Kept apart from HTTP so it can be tested. */
  async dispatch(msg, ctx) {
    const s = this.plugin.settings;
    const p = msg.params || {};
    switch (msg.method) {
      case "initialize":
        return { result: {
          protocolVersion: MCP_PROTOCOLS.includes(p.protocolVersion) ? p.protocolVersion : MCP_PROTOCOLS[1],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: MCP_NAME, title: "Elton AI — Obsidian vault", version: this.plugin.manifest ? this.plugin.manifest.version : "" },
          instructions: "These tools are the user's Obsidian vault, through the Elton AI plugin. Search before answering anything about their notes; read a note before editing it; new notes follow the user's own templates. Some folders are private and never appear. Every change lands in the plugin's edit history and can be undone.",
        } };
      case "ping":
        return { result: {} };
      case "tools/list":
        if (ctx.external) await this.skillsFor().catch(() => {});
        return { result: { tools: mcpTools(s, this.plugin, { native: !!ctx.native }) } };
      case "tools/call":
        return { result: await this.call(ctx, String(p.name || ""), p.arguments || {}) };
      default:
        return { error: { code: -32601, message: "Method not found: " + msg.method } };
    }
  }

  async skillsFor() { await new Agent(this.plugin).ensureSkills(); }

  async call(ctx, name, args) {
    const plugin = this.plugin;
    const s = plugin.settings;
    const text = (x, isError) => ({ content: [{ type: "text", text: String(x) }], isError: !!isError });
    if (!mcpTools(s, plugin, { native: !!ctx.native }).some((x) => x.name === name)) {
      return text(`There is no tool called "${name}" — it is switched off in the Elton AI settings, or never existed.`, true);
    }
    const agent = ctx.agent || new Agent(plugin);
    const J = plugin.journal;
    const before = J ? J.channel : null;
    if (ctx.external && J) J.channel = "mcp";
    try {
      const out = await agent.runTool(name, args && typeof args === "object" ? args : {}, {
        onEvent: ctx.onEvent || (() => {}),
        confirm: ctx.confirm || ((o) => askInObsidian(plugin.app, o)),
      });
      if (ACTION_TOOLS.has(name) || (name === "daily_note" && args && args.open)) agent.acted = true;
      const cap = LONG_RESULT_TOOLS.has(name) ? 64000 : 8000;
      return text(name === "read_note" ? String(out == null ? "" : out) : String(out == null ? "" : out).slice(0, cap));
    } catch (e) {
      return text("That failed: " + ((e && e.message) || e), true);
    } finally {
      if (ctx.external && J) J.channel = before;
    }
  }
}

/** A question asked in Obsidian on behalf of an agent running somewhere else. */
function askInObsidian(app, { title, body, note, danger }) {
  return new Promise((resolve) => {
    const m = new Modal(app);
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); m.close(); };
    m.titleEl.setText(title || t("Confirm change"));
    m.contentEl.createDiv({ cls: "oa-hint", text: t("An agent connected to your vault asks:") });
    if (body) m.contentEl.createEl("pre", { cls: "oa-mcp-ask", text: body });
    if (note) m.contentEl.createDiv({ cls: "oa-hint", text: note });
    const row = m.contentEl.createDiv({ cls: "modal-button-container" });
    row.createEl("button", { text: t("Cancel") }).onclick = () => finish(false);
    const yes = row.createEl("button", { cls: danger ? "mod-warning oa-danger" : "mod-cta", text: danger ? t("Delete") : t("Allow") });
    yes.onclick = () => finish(true);
    m.onClose = () => finish(false);
    m.open();
  });
}

/* ── finding the programs ─────────────────────────────────── */

const _engineFound = {};
let _shellPath = null;

function homeDir() {
  const os = nodeRequire("os");
  return os ? os.homedir() : "";
}

/** Where installers put them. A GUI app on a Mac does not inherit the shell's PATH, so looking is not optional. */
function engineCandidates(engine) {
  const path = nodeRequire("path");
  const home = homeDir();
  const env = (typeof process !== "undefined" && process.env) || {};
  const j = (...p) => path.join(...p);
  if (Platform.isWin) {
    const appData = env.APPDATA || j(home, "AppData", "Roaming");
    const local = env.LOCALAPPDATA || j(home, "AppData", "Local");
    return engine === "claude"
      ? [j(home, ".local", "bin", "claude.exe"), j(appData, "npm", "claude.cmd"), j(home, ".bun", "bin", "claude.exe")]
      : [j(local, "Programs", "OpenAI", "Codex", "bin", "codex.exe"), j(appData, "npm", "codex.cmd"), j(home, ".local", "bin", "codex.exe")];
  }
  const dirs = [j(home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", j(home, ".npm-global", "bin"),
    j(home, ".bun", "bin"), j(home, ".volta", "bin"), "/usr/bin"];
  const out = dirs.map((d) => j(d, engine));
  if (engine === "claude") out.splice(1, 0, j(home, ".claude", "local", "claude"));
  if (engine === "codex") out.push("/Applications/Codex.app/Contents/Resources/codex");
  return out;
}

/** The login shell's PATH on a Mac or Linux, once: that is where npm and Homebrew live. */
async function shellPath() {
  if (_shellPath !== null) return _shellPath;
  _shellPath = "";
  if (Platform.isWin) return _shellPath;
  const cp = nodeRequire("child_process");
  const sh = (process.env && process.env.SHELL) || "/bin/zsh";
  _shellPath = await new Promise((resolve) => {
    cp.execFile(sh, ["-ilc", "printf %s \"$PATH\""], { timeout: 5000 }, (err, out) => resolve(err ? "" : String(out || "").trim().split("\n").pop()));
  });
  return _shellPath;
}

/** PATH for the child: its own folder first (npm shims need node beside them), then the shell's. */
async function engineEnv(bin) {
  const path = nodeRequire("path");
  const env = Object.assign({}, process.env);
  const sep = Platform.isWin ? ";" : ":";
  const key = Platform.isWin ? (Object.keys(env).find((k) => k.toUpperCase() === "PATH") || "Path") : "PATH";
  const extra = [path.dirname(bin), await shellPath()].filter(Boolean);
  env[key] = extra.concat([env[key] || ""]).join(sep);
  return env;
}

/** cmd.exe needs each argument quoted by hand when the program is a .cmd shim. */
function quoteCmd(a) {
  const v = String(a);
  return /^[A-Za-z0-9_.:\\/=@+-]+$/.test(v) ? v : "\"" + v.replace(/"/g, "\"\"") + "\"";
}

function runProgram(bin, args, { input = "", env, cwd, timeout = 15000, onLine, onChild } = {}) {
  const cp = nodeRequire("child_process");
  return new Promise((resolve, reject) => {
    const isCmd = /\.(cmd|bat)$/i.test(bin);
    let child;
    try {
      child = cp.spawn(isCmd ? quoteCmd(bin) : bin, isCmd ? args.map(quoteCmd) : args,
        { cwd, env, windowsHide: true, shell: isCmd });
    } catch (e) { reject(e); return; }
    if (onChild) onChild(child);
    let out = "", err = "", buf = "";
    const timer = timeout ? window.setTimeout(() => { try { child.kill(); } catch {} }, timeout) : null;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      if (!onLine) { out += d; return; }
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) { try { onLine(line); } catch (e) { console.warn("[Elton AI] engine line:", e); } }
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => { err = (err + d).slice(-8000); });
    child.on("error", (e) => { if (timer) window.clearTimeout(timer); reject(e); });
    child.on("close", (code, signal) => {
      if (timer) window.clearTimeout(timer);
      if (onLine && buf.trim()) { try { onLine(buf.trim()); } catch {} }
      resolve({ code, signal, out, err });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input || "", "utf8");
  });
}

/**
 * Find the program and ask it who it is. { bin, version, signedIn, how } or
 * { error }. Cached for the session; `force` looks again.
 */
async function findEngine(plugin, engine, { force = false } = {}) {
  if (!enginesAvailable()) return { error: t("This works only on a computer.") };
  if (_engineFound[engine] && !force) return _engineFound[engine];
  const fs = nodeRequire("fs");
  const manual = String((plugin.settings.enginePath || {})[engine] || "").trim();
  const tries = manual ? [manual] : [];
  // What the PATH says first, then the usual places.
  try {
    const cp = nodeRequire("child_process");
    const found = await new Promise((resolve) => {
      if (Platform.isWin) cp.execFile("where", [engine], { timeout: 5000, windowsHide: true }, (e, out) => resolve(e ? "" : String(out)));
      else shellPath().then((p) => cp.execFile("/bin/sh", ["-c", `command -v ${engine}`], { timeout: 5000, env: Object.assign({}, process.env, { PATH: p || process.env.PATH }) }, (e, out) => resolve(e ? "" : String(out))));
    });
    const lines = found.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    // .exe before .cmd: no shell in between, no quoting to get wrong.
    lines.sort((a, b) => (/\.exe$/i.test(b) ? 1 : 0) - (/\.exe$/i.test(a) ? 1 : 0));
    tries.push(...lines.filter((x) => !Platform.isWin || /\.(exe|cmd|bat)$/i.test(x)));
  } catch {}
  tries.push(...engineCandidates(engine));

  const bin = tries.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
  if (!bin) { _engineFound[engine] = { error: "not-found" }; return _engineFound[engine]; }
  const env = await engineEnv(bin);
  const info = { bin, version: "", signedIn: null, how: "" };
  try {
    const v = await runProgram(bin, ["--version"], { env, timeout: 15000 });
    info.version = String(v.out || "").trim().split(/\s+/).find((x) => /^\d+\.\d+/.test(x)) || String(v.out || "").trim();
  } catch (e) { _engineFound[engine] = { error: String((e && e.message) || e), bin }; return _engineFound[engine]; }
  try {
    if (engine === "claude") {
      const r = await runProgram(bin, ["auth", "status"], { env, timeout: 15000 });
      const j = JSON.parse(String(r.out || "{}"));
      info.signedIn = !!j.loggedIn;
      info.how = j.authMethod === "claude.ai" ? t("Claude subscription") : j.authMethod ? t("API key") : "";
    } else {
      const r = await runProgram(bin, ["login", "status"], { env, timeout: 15000 });
      const said = String((r.out || "") + (r.err || ""));
      info.signedIn = r.code === 0 && !/not logged in/i.test(said);
      info.how = /chatgpt/i.test(said) ? t("ChatGPT subscription") : /api key/i.test(said) ? t("API key") : "";
    }
  } catch { info.signedIn = null; }
  _engineFound[engine] = info;
  return info;
}

/* ── what the programs print ──────────────────────────────── */

/** Claude Code's stream-json, one line at a time. Pure: state in, state out. */
function readClaudeLine(st, line, onDelta) {
  let j;
  try { j = JSON.parse(line); } catch { return st; }
  if (j.type === "system" && j.subtype === "init") {
    const srv = (j.mcp_servers || []).find((x) => x && x.name === "elton");
    if (srv && srv.status !== "connected") st.serverTrouble = srv.status;
    st.model = j.model || st.model;
  } else if (j.type === "stream_event" && j.event) {
    const e = j.event;
    if (e.type === "message_start") st.draft = "";
    else if (e.type === "content_block_start" && e.content_block && e.content_block.type === "tool_use") {
      // Words said before a tool call are "let me look" — not the answer.
      st.draft = "";
      if (onDelta) onDelta(null, "");
    } else if (e.type === "content_block_delta" && e.delta && e.delta.type === "text_delta") {
      st.draft += e.delta.text;
      if (onDelta) onDelta(e.delta.text, st.draft);
    }
  } else if (j.type === "assistant" && j.message && Array.isArray(j.message.content)) {
    // Its own web search does not pass through our tools, so without this the
    // panel said "Thinking…" for the half minute the search took.
    for (const c of j.message.content) if (c && c.type === "tool_use") webStatus(st, c.name, c.input);
  } else if (j.type === "result") {
    st.done = true;
    st.final = typeof j.result === "string" ? j.result : st.draft;
    if (j.is_error || (j.subtype && j.subtype !== "success")) st.error = String(j.result || j.subtype || "error");
  }
  return st;
}

/** Say on screen that the engine itself went to the internet. */
function webStatus(st, name, input) {
  if (!st.onAction) return;
  const i = input || {};
  if (name === "WebSearch" || name === "web_search") st.onAction(t("Searching the web: {0}", i.query || ""));
  else if (name === "WebFetch") st.onAction(t("Reading the article…"));
}

/** Codex's --json events. Its messages arrive whole; the last one is the answer. */
function readCodexLine(st, line, onDelta) {
  let j;
  try { j = JSON.parse(line); } catch { return st; }
  const item = j.item || {};
  if ((j.type === "item.started" || j.type === "item.completed") && item.type === "mcp_tool_call") {
    if (onDelta) onDelta(null, "");
    st.draft = "";
  } else if (j.type === "item.started" && item.type === "web_search") {
    webStatus(st, "web_search", item);
  } else if (j.type === "item.completed" && item.type === "agent_message") {
    st.draft = String(item.text || "");
    st.final = st.draft;
    if (onDelta) onDelta(st.draft, st.draft);
  } else if (j.type === "turn.completed") {
    st.done = true;
  } else if (j.type === "turn.failed") {
    st.done = true;
    st.error = String((j.error && j.error.message) || "turn failed");
  } else if (j.type === "error") {
    st.error = String(j.message || "error");
  }
  return st;
}

/** Words, not a stack trace, for what went wrong. */
function engineErrorText(engine, raw) {
  const label = ENGINE_LABELS[engine];
  const said = String(raw || "").trim();
  if (/ENOENT|not-found/i.test(said)) return t("{0} was not found on this computer. Install it, or give the path on the MCP tab.", label);
  if (/not logged in|please run \/login|invalid api key|log ?in|unauthori[sz]ed|authentication/i.test(said)) {
    return t("{0} is not signed in. Open a terminal, run «{1}», sign in — then ask again.", label, ENGINE_LOGIN[engine]);
  }
  if (/usage limit|rate.?limit|limit reached|quota|too many requests/i.test(said)) {
    return t("{0}: the subscription limit is used up for now. {1}", label, said.slice(0, 300));
  }
  return t("{0} could not answer: {1}", label, said.slice(0, 400) || t("no reason given"));
}

/** Arguments for Claude Code: only our tools, our prompt, nothing of the user's own setup. */
function claudeArgs({ configPath, systemPath, model, native, jsonInput = false }) {
  const builtIn = native ? "WebSearch,WebFetch" : "";
  const allowed = "mcp__elton__*" + (native ? ",WebSearch,WebFetch" : "");
  const a = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--tools", builtIn,
    "--strict-mcp-config", "--mcp-config", configPath,
    "--allowedTools", allowed,
    "--permission-mode", "dontAsk",
    "--system-prompt-file", systemPath,
    "--no-session-persistence",
    // No hooks, no settings files: a hook of the user's own writing a journal
    // entry for every answer in the panel would be a surprise.
    "--setting-sources", ""];
  if (model) a.push("--model", model);
  // Pictures travel inside the message, which plain text input cannot carry.
  if (jsonInput) a.push("--input-format", "stream-json");
  return a;
}

/** Arguments for Codex: no shell, no files, no apps — the vault server and nothing else. */
function codexArgs({ url, dir, model, native, instructions, images = [] }) {
  const off = ["shell_tool", "unified_exec", "view_image", "apps", "browser_use", "computer_use"];
  const a = ["exec", "--json", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules",
    "-s", "read-only", "-C", dir,
    "-c", `mcp_servers.elton.url=${JSON.stringify(url)}`,
    "-c", "mcp_servers.elton.default_tools_approval_mode=\"approve\"",
    "-c", "approval_policy=\"never\"",
    "-c", native ? "web_search=\"live\"" : "web_search=\"disabled\""];
  for (const f of off) a.push("-c", `features.${f}=false`);
  if (instructions) a.push("-c", `developer_instructions=${JSON.stringify(instructions)}`);
  if (model) a.push("-m", model);
  for (const p of images) a.push("-i", p);
  a.push("-");
  return a;
}

/** Earlier turns, written out: each run starts fresh, so the conversation travels with it. */
function transcriptFor(history, plugin) {
  const sp = convSpeakers(plugin);
  const turns = (history || []).filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-20);
  if (!turns.length) return "";
  const lines = turns.map((m) => `${m.role === "user" ? sp.user : sp.assistant}: ${m.content.slice(0, 4000)}`);
  return "[The conversation so far, oldest first]\n" + lines.join("\n\n") + "\n[End of the conversation so far]\n\n";
}

const ENGINE_NOTE = "\n\nWhere you are running: the user's own agent program started by the Elton AI plugin. "
  + "Your only tools are the vault tools from the «elton» server — there is no file system and no shell here, on purpose: "
  + "private folders and the user's permissions are enforced by those tools. "
  // Seen live with Opus: asked what a note said, it also opened it on screen.
  + "Read notes to answer; put one on screen (open_note, daily_note with open) only when the user asks to see it. "
  + "Do not mention this setup unless asked.";

/* ── the agent that answers through a program ─────────────── */

class CliAgent extends Agent {
  constructor(plugin, engine) {
    super(plugin);
    this.engine = engine;
    this.child = null;
  }

  cancel() {
    super.cancel();
    if (this.child) { try { this.child.kill(); } catch {} }
  }

  async runInner(history, userText, { onEvent, confirm, onSegment, onDelta, written = false, channel = "", images = null, screen = false }) {
    const plugin = this.plugin;
    const s = plugin.settings;
    const pics = Array.isArray(images) ? images.filter((x) => x && x.base64) : [];
    this.remote = channel === "connector" || channel === "telegram";
    await this.ensureSkills();

    const found = await findEngine(plugin, this.engine);
    if (!found || found.error) throw new Error(engineErrorText(this.engine, found && found.error));
    if (found.signedIn === false) throw new Error(engineErrorText(this.engine, "not logged in"));

    const server = plugin.mcp;
    await server.ensure();
    const native = nativeWeb(s);
    const token = server.register({ agent: this, native, onEvent: onEvent || (() => {}), confirm: confirm || (async () => false) });

    const fs = nodeRequire("fs");
    const os = nodeRequire("os");
    const path = nodeRequire("path");
    // An empty folder to stand in: no project instructions to pick up, nothing to read.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "elton-ai-"));
    try {
      const system = (await buildSystemPrompt(plugin, { written, channel, screen })) + ENGINE_NOTE;
      const prompt = transcriptFor(history, plugin) + (await this.openerFor(userText, channel));
      const url = server.url(token);
      const env = await engineEnv(found.bin);
      const model = String((s.engineModel || {})[this.engine] || "").trim();
      let st = { draft: "", final: null, error: null, done: false };
      st.onAction = onEvent ? (text) => onEvent({ kind: "action", text }) : null;
      let args;
      let input = prompt;
      const read = this.engine === "claude" ? readClaudeLine : readCodexLine;
      if (this.engine === "claude") {
        const configPath = path.join(dir, "mcp.json");
        const systemPath = path.join(dir, "system.md");
        fs.writeFileSync(configPath, JSON.stringify({ mcpServers: { elton: { type: "http", url } } }));
        fs.writeFileSync(systemPath, system);
        args = claudeArgs({ configPath, systemPath, model, native, jsonInput: pics.length > 0 });
        if (pics.length) {
          input = JSON.stringify({ type: "user", message: { role: "user", content: [
            ...pics.map((p) => ({ type: "image", source: { type: "base64", media_type: p.mime || "image/png", data: p.base64 } })),
            { type: "text", text: prompt },
          ] } }) + "\n";
        }
      } else {
        /* The instructions go on the command line when they fit. Windows caps
           a command line at 32K characters, and a .cmd shim runs through
           cmd.exe, where quotes and percent signs mean something — so then
           they travel at the top of the message instead. */
        const shim = /\.(cmd|bat)$/i.test(found.bin);
        const inline = !shim && JSON.stringify(system).length < 20000;
        if (!inline) input = `<instructions>\n${system}\n</instructions>\n\n${prompt}`;
        const imagePaths = pics.map((p, i) => {
          const f = path.join(dir, `picture-${i + 1}.${p.mime === "image/jpeg" ? "jpg" : "png"}`);
          fs.writeFileSync(f, Buffer.from(p.base64, "base64"));
          return f;
        });
        args = codexArgs({ url, dir, model, native, instructions: inline ? system : "", images: imagePaths });
      }
      const r = await runProgram(found.bin, args, {
        input, env, cwd: dir, timeout: ENGINE_TIMEOUT,
        onChild: (c) => { this.child = c; },
        onLine: (line) => { st = read(st, line, this.cancelled ? null : onDelta); },
      });
      this.child = null;
      if (this.cancelled) return null;
      if (st.error) throw new Error(engineErrorText(this.engine, st.error));
      /* A stray English «I » before a Russian answer — seen live from Opus
         («I записал это…»). Only that exact shape, nothing cleverer. */
      const text = String(st.final == null ? "" : st.final).trim().replace(/^I (?=[а-яё])/i, "");
      if (!text) throw new Error(engineErrorText(this.engine, (r.err || "").split("\n").filter(Boolean).slice(-3).join(" ") || `exit ${r.code}`));
      if (onSegment) onSegment(text);
      return text;
    } catch (e) {
      if (this.cancelled) return null;
      if (e && /ENOENT/.test(String(e.message || e))) throw new Error(engineErrorText(this.engine, "ENOENT"));
      throw e;
    } finally {
      this.child = null;
      server.unregister(token);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    }
  }
}

/* ── connecting outside agents ────────────────────────────── */

/** Add the vault server to Claude Code or Codex, replacing an older address. */
async function connectEngine(plugin, engine) {
  const found = await findEngine(plugin, engine);
  if (!found || found.error) throw new Error(engineErrorText(engine, found && found.error));
  const url = plugin.mcp.externalUrl();
  if (!url) throw new Error(t("Turn the server on first."));
  const env = await engineEnv(found.bin);
  const rm = engine === "claude" ? ["mcp", "remove", "--scope", "user", MCP_NAME] : ["mcp", "remove", MCP_NAME];
  await runProgram(found.bin, rm, { env, timeout: 20000 }).catch(() => {});
  const add = engine === "claude"
    ? ["mcp", "add", "--scope", "user", "--transport", "http", MCP_NAME, url]
    : ["mcp", "add", MCP_NAME, "--url", url];
  const r = await runProgram(found.bin, add, { env, timeout: 20000 });
  if (r.code !== 0) throw new Error(String(r.err || r.out || `exit ${r.code}`).trim().slice(0, 300));
  return true;
}
