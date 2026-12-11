/* ============================================================
 *  Does what the assistant wrote actually render?
 *
 *  A dataview query with a typo, a base with a sort written as a
 *  string — Obsidian shows a grey box or an error, and the person
 *  finds out after being told "here is your table". A guide cuts
 *  these down; checking cuts them out. After a note is written its
 *  dataview, dataviewjs and base blocks are looked at here, and
 *  what is wrong goes back to the model while it can still fix it.
 *
 *  Nothing is executed that the note would not run anyway, and less:
 *  a dataview query is read-only and goes through Dataview itself;
 *  dataviewjs is only parsed, never run — it is code the model wrote,
 *  and running it to see would be running it.
 * ========================================================== */

const BASE_TOP_KEYS = new Set(["filters", "formulas", "properties", "summaries", "views"]);
const BASE_VIEW_TYPES = new Set(["table", "cards", "list", "map", "kanban"]);

/** Is the Bases core plugin on in this vault? */
function basesReady(app) {
  const ip = app && app.internalPlugins;
  const p = ip && ip.getPluginById ? ip.getPluginById("bases") : null;
  return !!(p && p.enabled);
}

/** Dataview's plugin object when it is installed and loaded, else null. */
function dataviewPlugin(app) {
  const p = app && app.plugins && app.plugins.plugins && app.plugins.plugins.dataview;
  return p && p.api ? p : null;
}

/** Brackets and quotes that do not close — the usual way an expression breaks. */
function expressionProblem(expr) {
  const s = String(expr);
  let depth = 0, quote = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") { depth--; if (depth < 0) return "a ) with no ( before it"; }
  }
  if (quote) return "a quote that is never closed";
  if (depth > 0) return "a ( that is never closed";
  // Date minus date is a Duration: .round() and friends exist on .days, not on it.
  if (/(?:now\(\)|today\(\)|date\([^)]*\)|\.ctime|\.mtime)\s*\)\s*\.(?:round|floor|ceil|toFixed)\(/.test(s)) {
    return "a date difference is a Duration — take .days (or .hours) before .round()";
  }
  return "";
}

/** What is wrong with a base definition, in words. Empty when it looks right. */
function checkBase(yamlText) {
  const out = [];
  if (typeof obsidian.parseYaml !== "function") return out;
  let y;
  try {
    y = obsidian.parseYaml(String(yamlText || ""));
  } catch (e) {
    return ["it is not valid YAML (" + String((e && e.message) || e).split("\n")[0]
      + "). Wrap every expression in single quotes, with double quotes inside: 'status == \"done\"'"];
  }
  if (!y || typeof y !== "object" || Array.isArray(y)) {
    return ["it is empty or not a mapping — a base is YAML with filters, formulas, properties and views at the top"];
  }
  for (const k of Object.keys(y)) {
    if (!BASE_TOP_KEYS.has(k)) out.push(`"${k}" is not a key a base has — only filters, formulas, properties, summaries, views`);
  }
  const expr = (e, where) => { const p = expressionProblem(e); if (p) out.push(`${where}: ${p}`); };
  const filter = (f, where) => {
    if (f == null) return;
    if (typeof f === "string") return expr(f, where);
    if (Array.isArray(f)) { out.push(`${where}: a list of conditions goes under and:, or: or not:`); return; }
    if (typeof f !== "object") { out.push(`${where}: a filter is a quoted expression or and / or / not`); return; }
    const keys = Object.keys(f);
    if (keys.length !== 1 || !["and", "or", "not"].includes(keys[0])) {
      out.push(`${where}: a filter group takes exactly one key — and, or or not`);
      return;
    }
    const list = f[keys[0]];
    if (!Array.isArray(list)) { out.push(`${where}.${keys[0]} must be a list`); return; }
    list.forEach((x, i) => filter(x, `${where}.${keys[0]}[${i}]`));
  };
  filter(y.filters, "filters");

  const formulas = y.formulas && typeof y.formulas === "object" && !Array.isArray(y.formulas) ? y.formulas : {};
  if (y.formulas != null && formulas !== y.formulas) out.push("formulas must be a mapping of name: 'expression'");
  for (const [k, v] of Object.entries(formulas)) {
    if (typeof v !== "string") out.push(`formulas.${k} must be a quoted expression`);
    else expr(v, `formulas.${k}`);
  }
  if (y.properties && typeof y.properties === "object") {
    for (const k of Object.keys(y.properties)) {
      if (!/^(note|formula|file)\./.test(k)) out.push(`properties: write note.${k}, not ${k} — a bare name is ignored there`);
    }
  }

  if (!Array.isArray(y.views) || !y.views.length) {
    out.push("views: it needs a list with at least one view");
    return out;
  }
  y.views.forEach((v, i) => {
    const w = `views[${i}]`;
    if (!v || typeof v !== "object") { out.push(`${w} is not a view`); return; }
    if (!BASE_VIEW_TYPES.has(v.type)) out.push(`${w}.type "${v.type}" — use table, cards, list, map or kanban`);
    if (v.order != null && !Array.isArray(v.order)) out.push(`${w}.order must be a list of properties`);
    if (v.groupBy != null && (typeof v.groupBy !== "object" || !v.groupBy.property)) out.push(`${w}.groupBy needs property:`);
    if (v.type === "kanban" && !(v.groupBy && v.groupBy.property)) out.push(`${w}: a kanban view needs groupBy.property — the property its columns come from`);
    if (v.sort != null) {
      if (!Array.isArray(v.sort)) out.push(`${w}.sort must be a list of { property, direction }`);
      else v.sort.forEach((x, j) => {
        if (!x || typeof x !== "object" || !x.property) out.push(`${w}.sort[${j}] needs property:`);
        else if (x.direction != null && !/^(ASC|DESC)$/.test(String(x.direction))) out.push(`${w}.sort[${j}].direction is ASC or DESC, in capitals`);
      });
    }
    filter(v.filters, `${w}.filters`);
    const used = [
      ...(Array.isArray(v.order) ? v.order : []),
      ...(Array.isArray(v.sort) ? v.sort.map((x) => x && x.property) : []),
      v.groupBy && v.groupBy.property,
    ];
    for (const p of used) {
      const m = /^formula\.(.+)$/.exec(String(p || ""));
      if (m && !(m[1] in formulas)) out.push(`${w} uses formula.${m[1]}, but formulas has no "${m[1]}"`);
    }
  });
  return out;
}

/**
 * Every dataview, dataviewjs and base block in `text`, checked.
 * Returns [{ ok, line }] in the order they appear.
 */
async function checkWrittenBlocks(app, text, sourcePath) {
  const res = [];
  const re = /^```(dataviewjs|dataview|base)[^\S\n]*\n([\s\S]*?)^```/gm;
  const n = { dataview: 0, dataviewjs: 0, base: 0 };
  let m;
  while ((m = re.exec(String(text || "")))) {
    const kind = m[1], src = m[2];
    const label = `the ${kind} block` + (++n[kind] > 1 ? " #" + n[kind] : "");
    if (kind === "base") {
      if (!basesReady(app)) {
        res.push({ ok: false, line: `${label}: Bases is switched off in this vault (Settings → Core plugins), so it shows as grey text. Say so, or use a plain list.` });
        continue;
      }
      const p = checkBase(src);
      res.push(p.length ? { ok: false, line: `${label} will not render: ${p.join("; ")}` } : { ok: true, line: `${label} is well-formed.` });
      continue;
    }
    const dv = dataviewPlugin(app);
    if (!dv) {
      res.push({ ok: false, line: `${label}: Dataview is not installed here, so it shows as grey text. Use a base or a plain list instead.` });
      continue;
    }
    if (kind === "dataviewjs") {
      if (dv.settings && dv.settings.enableDataviewJs === false) {
        res.push({ ok: false, line: `${label}: JavaScript queries are switched off in Dataview's settings, so it will not run. Use a plain dataview query, or tell the user to turn on «Enable JavaScript queries».` });
        continue;
      }
      try {
        // Parsed, not run: the constructor compiles the body and stops there.
        const AsyncFunction = Object.getPrototypeOf(async function () { /* only its constructor */ }).constructor;
        new AsyncFunction("dv", "input", src);
        res.push({ ok: true, line: `${label} parses (it was not run, so mistakes in what it calls would only show in the note).` });
      } catch (e) {
        res.push({ ok: false, line: `${label} has a syntax error: ${e && e.message}` });
      }
      continue;
    }
    try {
      const r = await dv.api.query(src, sourcePath);
      if (r && r.successful) {
        const v = r.value || {};
        const rows = Array.isArray(v.values) ? v.values.length : 0;
        res.push({ ok: true, line: `${label} runs and returns ${rows} ${rows === 1 ? "row" : "rows"}`
          + (rows ? "." : " — nothing matched. If that is not expected, FROM or a field name is wrong; look at a real note's properties.") });
      } else {
        res.push({ ok: false, line: `${label} fails: ${String((r && r.error) || "unknown error").split("\n").slice(0, 6).join(" ").slice(0, 400)}` });
      }
    } catch (e) {
      res.push({ ok: true, line: `${label} could not be checked (${e && e.message}).` });
    }
  }
  return res;
}

/** The checks as a few lines for the tool result; "" when there was nothing to check. */
function checkReport(results) {
  if (!results || !results.length) return "";
  const bad = results.some((r) => !r.ok);
  return "\n\nChecked whether it renders:\n- " + results.map((r) => r.line).join("\n- ")
    + (bad ? "\nFix what does not work (replace_in_note) before you answer. Do not call it ready until it is." : "");
}
