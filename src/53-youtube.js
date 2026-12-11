/* ============================================================
 *  YouTube: send a link, get the gist (5.0)
 *
 *  The transcript comes from Apify — the same actor the vault's own
 *  media-summary script uses, with the person's own Apify key (the free
 *  plan's monthly credit covers a lot of videos). The assistant then
 *  answers from it like from a note: a summary with clickable time
 *  codes, or whatever was asked. A tool, not a button, so it works
 *  the same from the panel, the phone, Telegram, Claude Code and Codex.
 * ========================================================== */

const YT_ACTOR = "pintostudio~youtube-transcript-scraper";
const APIFY_KEY_PAGE = "https://console.apify.com/settings/integrations";
const APIFY_APPROVE_PAGE = "https://console.apify.com/actors/" + YT_ACTOR.replace("~", "/");
const YT_MAX_CHARS = 60000;

/** The 11-character id from any of the link shapes people paste. */
function youtubeId(url) {
  const u = String(url || "").trim();
  const m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/|v\/)|youtu\.be\/|m\.youtube\.com\/watch\?(?:.*&)?v=)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : "";
}

function clock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

/**
 * Segments → lines of about half a minute, each with its time. A line per
 * caption is three times the text for the same words, and the model only
 * needs to know roughly where something was said.
 */
function transcriptLines(segments) {
  const out = [];
  let start = null;
  let buf = [];
  for (const seg of segments || []) {
    const text = String((seg && seg.text) || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const at = Number(seg.start != null ? seg.start : seg.offset != null ? seg.offset : 0) || 0;
    if (start === null) start = at;
    buf.push(text);
    if (at - start >= 25) { out.push(`[${clock(start)}] ${buf.join(" ")}`); start = null; buf = []; }
  }
  if (buf.length) out.push(`[${clock(start || 0)}] ${buf.join(" ")}`);
  return out;
}

/** What the tool hands the model: the video, the transcript, and what a good answer looks like. */
function youtubeBrief(url, id, data) {
  const segs = Array.isArray(data && data.data) ? data.data : [];
  const lines = transcriptLines(segs);
  if (!lines.length) return "This video has no transcript (no subtitles, not even automatic ones), so its content cannot be read. Tell the user that plainly.";
  let text = lines.join("\n");
  let cut = "";
  if (text.length > YT_MAX_CHARS) {
    text = text.slice(0, YT_MAX_CHARS);
    cut = "\n[The transcript is longer — this is the first part. Say so if it matters for the answer.]";
  }
  const title = (data && (data.title || data.videoTitle)) || "YouTube video";
  return `Video: "${title}" — ${url}\n`
    + `To link a moment, use https://youtu.be/${id}?t=SECONDS (for example [12:30](https://youtu.be/${id}?t=750)).\n\n`
    + "If the user only sent the link, answer in their language with: the gist in two or three sentences; the key ideas as a list, "
    + "each with a sentence of substance — facts, numbers, names, tools, not generalities; 5–10 key moments as clickable time codes; "
    + "and what is worth looking into further. Write it as a note only if they ask for one.\n\n"
    + `Transcript:\n${text}${cut}`;
}

/** Fetch the transcript through Apify. Returns the text for the model, never throws. */
async function youtubeTool(plugin, url) {
  const s = plugin.settings;
  const id = youtubeId(url);
  if (!id) return "That does not look like a YouTube video link. Ask the user for the link to the video itself.";
  const key = String(s.apifyKey || "").trim();
  if (!key) {
    return "Watching YouTube videos needs a free Apify key, and none is set. Tell the user, briefly and kindly: "
      + "open Settings → Elton AI → Connections → Apify, get a key at apify.com (free, a minute; the free plan covers plenty of videos) "
      + "and paste it into «YouTube videos». Then send the link again. Do not try to guess what the video says.";
  }
  let res;
  try {
    res = await requestUrl({
      url: `https://api.apify.com/v2/acts/${YT_ACTOR}/run-sync-get-dataset-items`,
      method: "POST",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + key },
      body: JSON.stringify({ videoUrl: `https://www.youtube.com/watch?v=${id}` }),
      throw: false,
    });
  } catch (e) {
    return "Could not reach Apify: " + ((e && e.message) || e) + ". Tell the user the video could not be fetched and to try again in a minute.";
  }
  if (res.status === 401) return "Apify rejected the key. Tell the user to check the Apify key in Settings → Connections → Apify — paste it again, without spaces.";
  if (res.status === 403) {
    return "Apify asks for a one-time permission for this transcript tool. Tell the user: open " + APIFY_APPROVE_PAGE
      + " while signed in to Apify, press Approve, then send the link again.";
  }
  if (res.status === 402) return "The Apify account is out of credit for this month. Tell the user so; it renews monthly, or can be topped up at apify.com.";
  if (res.status < 200 || res.status >= 300) return `Apify answered ${res.status}. Tell the user the transcript could not be fetched right now.`;
  let items = [];
  try { items = res.json; } catch { items = []; }
  const first = Array.isArray(items) ? items[0] : null;
  if (!first) return "No transcript came back for this video — it may be private, age-restricted or without subtitles. Tell the user that.";
  return youtubeBrief(`https://youtu.be/${id}`, id, first);
}

/* ============================================================
 *  Articles: send a link, get the gist (5.0)
 *
 *  With an Apify key the page is read by the same crawler the vault's
 *  media-summary script uses — it renders JavaScript, drops cookie
 *  banners and returns clean text. Without one the plugin fetches the
 *  page itself and takes the text of its article, which is enough for
 *  most blogs and news; a beginner gets it working with nothing to set.
 * ========================================================== */

const WEB_ACTOR = "apify~website-content-crawler";

function isHttpUrl(u) {
  try { const x = new URL(String(u || "").trim()); return x.protocol === "http:" || x.protocol === "https:"; } catch { return false; }
}

/** Visible text of a page's article, from its HTML. */
function pageText(html) {
  let doc;
  try { doc = new DOMParser().parseFromString(String(html || ""), "text/html"); } catch { return { title: "", text: "" }; }
  const title = ((doc.querySelector("meta[property='og:title']") || {}).content || (doc.querySelector("title") || {}).textContent || "").trim();
  doc.querySelectorAll("script, style, noscript, svg, nav, header, footer, aside, form, iframe, [aria-hidden='true']").forEach((e) => e.remove());
  const root = doc.querySelector("article") || doc.querySelector("main") || doc.body;
  if (!root) return { title, text: "" };
  const parts = [];
  root.querySelectorAll("h1, h2, h3, h4, p, li, blockquote, pre, td").forEach((e) => {
    const s = (e.textContent || "").replace(/\s+/g, " ").trim();
    if (!s) return;
    const tag = e.tagName.toLowerCase();
    parts.push(/^h[1-4]$/.test(tag) ? "## " + s : tag === "li" ? "- " + s : s);
  });
  let text = parts.join("\n");
  if (text.length < 200) text = (root.textContent || "").replace(/\s+/g, " ").trim();
  return { title, text };
}

/** What the tool hands the model. */
function articleBrief(url, title, text) {
  let body = String(text || "").trim();
  if (body.length < 120) return "Could not get readable text from this page (it may need a sign-in, or it is mostly pictures or video). Tell the user that plainly.";
  let cut = "";
  if (body.length > YT_MAX_CHARS) { body = body.slice(0, YT_MAX_CHARS); cut = "\n[The page is longer — this is the first part. Say so if it matters.]"; }
  return `Page: "${title || url}" — ${url}\n\n`
    + "If the user only sent the link, answer in their language with: the gist in two or three sentences; the key ideas as a list, "
    + "each with a sentence of substance — facts, numbers, names, arguments, not generalities; anything worth acting on; and a link back to the page. "
    + "Do not invent anything that is not in the text. Write it as a note only if they ask for one.\n\n"
    + `Text:\n${body}${cut}`;
}

/** Read the page directly: fast, free, enough for most articles. */
async function directPage(u) {
  try {
    const r = await requestUrl({ url: u, method: "GET", headers: { "Accept": "text/html,application/xhtml+xml" }, throw: false });
    if (r.status < 200 || r.status >= 300) return { status: r.status, title: "", text: "" };
    return { status: r.status, ...pageText(r.text) };
  } catch (e) {
    return { status: 0, title: "", text: "", error: (e && e.message) || String(e) };
  }
}

/** The same crawler media-summary uses: renders JavaScript, drops cookie banners. */
async function apifyPage(u, key) {
  try {
    const res = await requestUrl({
      url: `https://api.apify.com/v2/acts/${WEB_ACTOR}/run-sync-get-dataset-items?timeout=120`,
      method: "POST",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + key },
      body: JSON.stringify({ startUrls: [{ url: u }], maxCrawlPages: 1, maxCrawlDepth: 0, crawlerType: "playwright:adaptive", saveMarkdown: true, removeCookieWarnings: true }),
      throw: false,
    });
    if (res.status < 200 || res.status >= 300) return null;
    const it = (Array.isArray(res.json) ? res.json : [])[0] || {};
    return { url: it.url || u, title: (it.metadata && it.metadata.title) || it.title || "", text: it.markdown || it.text || "" };
  } catch { return null; }
}

/**
 * Read a web page. Never throws: every failure is a sentence for the model.
 * Direct first — a second or two and no cost; the crawler only when the
 * page gave no real text (it builds itself in the browser, or refused us).
 */
async function articleTool(plugin, url) {
  const u = String(url || "").trim();
  if (!isHttpUrl(u)) return "That does not look like a web address. Ask the user for the full link, starting with https://";
  if (youtubeId(u)) return youtubeTool(plugin, u);
  const key = String(plugin.settings.apifyKey || "").trim();
  const d = await directPage(u);
  if (d.text.length >= 600) return articleBrief(u, d.title, d.text);
  if (key) {
    const a = await apifyPage(u, key);
    if (a && String(a.text).trim().length >= 120) return articleBrief(a.url, a.title, a.text);
  }
  if (d.text.length >= 120) return articleBrief(u, d.title, d.text);
  if (!key) {
    return (d.status && d.status !== 200 ? `The page answered ${d.status}. ` : "This page shows no readable text without a browser. ")
      + "Tell the user: a free Apify key in Settings → Connections → Apify lets the assistant read such pages.";
  }
  return "Could not read this page" + (d.error ? ": " + d.error : "") + " — it may need a sign-in. Tell the user.";
}
