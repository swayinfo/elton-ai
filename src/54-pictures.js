/* ============================================================
 *  Pictures in the panel's chat (5.0)
 *
 *  A screenshot pasted with Ctrl+V, dropped on the panel or picked
 *  with the paperclip. The phone could already send a photo; the
 *  computer, where screenshots are actually made, could not.
 *
 *  The picture goes the way the phone's «what is this?» goes: a
 *  vision model looks at it and the assistant answers from what it
 *  saw, so it works whichever model writes the answers.
 * ========================================================== */

const PICTURE_MAX_SIDE = 2048;
const PICTURES_PER_MESSAGE = 4;

/* bufferToBase64 lives with the Telegram bridge (57-telegram.js). */

/**
 * A pasted or picked image, ready to send: no side over 2048 px. PNG is kept
 * where it can be — a screenshot is mostly text, and JPEG smears it — and
 * only a picture that would still weigh over 3 MB becomes JPEG.
 */
async function preparePicture(file) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error(t("not an image")));
    i.src = url;
  });
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  let blob = file;
  let mime = file.type === "image/png" ? "image/png" : "image/jpeg";
  const scale = Math.min(1, PICTURE_MAX_SIDE / Math.max(w, h, 1));
  if (scale < 1 || file.size > 3e6 || !/^image\/(png|jpeg)$/.test(file.type)) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const enc = (type, q) => new Promise((r) => c.toBlob(r, type, q));
    blob = await enc("image/png");
    mime = "image/png";
    if (!blob || blob.size > 3e6) { blob = await enc("image/jpeg", 0.9); mime = "image/jpeg"; }
  }
  const buf = await blob.arrayBuffer();
  return { url, mime, buf, base64: bufferToBase64(buf) };
}

/** The images among dropped or pasted things. */
function picturesIn(list) {
  return [...(list || [])].filter((f) => f && /^image\//.test(f.type));
}

/** «![[a.png]] what is this?» → the paths and the words, for drawing a bubble. */
function splitEmbeds(text) {
  const paths = [];
  const rest = String(text || "").replace(/!\[\[([^\]|]+?\.(?:png|jpe?g|gif|webp))(?:\|[^\]]*)?\]\]\s*/gi, (_, p) => { paths.push(p); return ""; });
  return { paths, text: rest.trim() };
}

/** Saved next to the conversation, where Obsidian puts attachments. */
async function savePictureToVault(plugin, p) {
  const app = plugin.app;
  const d = new Date();
  const two = (n) => String(n).padStart(2, "0");
  const ext = p.mime === "image/png" ? "png" : "jpg";
  const name = `Screenshot ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}.${ext}`;
  let path = name;
  try { path = await app.fileManager.getAvailablePathForAttachment(name, plugin.settings.convPath || ""); }
  catch { /* an older Obsidian: the root, as it would do itself */ }
  if (plugin.vault.inScope && !plugin.vault.inScope(path)) return null;
  await app.vault.createBinary(path, p.buf);
  return path;
}

/** What the assistant is told about the pictures, in front of the request. */
function picturesBrief(seen, saved, request) {
  const many = seen.length > 1;
  const looks = seen.map((s, i) => (many ? `Picture ${i + 1}:\n` : "") + s).join("\n\n");
  const kept = saved.filter(Boolean);
  return `[The user put ${many ? seen.length + " pictures" : "a picture"} (a screenshot or a photo) into the chat. `
    + `A vision model looked at ${many ? "them" : "it"}; here is what it shows:\n${looks}\n`
    + "— Answer the user's request from this. "
    + (kept.length
      ? `${many ? "They are" : "It is"} saved in the vault as ${kept.map((x) => `![[${x}]]`).join(", ")} — to put ${many ? "them" : "it"} into a note, embed exactly that.`
      : "The picture itself is not saved in the vault.")
    + "]\n\n" + (request || "What is in this picture?");
}

/** For an agent that sees the pictures itself: only where they are kept. */
function picturesDirectBrief(count, saved, request) {
  const kept = (saved || []).filter(Boolean);
  const many = count > 1;
  return `[The user attached ${many ? count + " pictures" : "a picture"} (a screenshot or a photo) — ${many ? "they are" : "it is"} in this message. `
    + (kept.length
      ? `${many ? "They are" : "It is"} saved in the vault as ${kept.map((x) => `![[${x}]]`).join(", ")} — to put ${many ? "them" : "it"} into a note, embed exactly that.`
      : "The picture itself is not saved in the vault.")
    + "]\n\n" + (request || "What is in this picture?");
}
