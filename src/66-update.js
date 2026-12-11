/* ============================================================
 *  «An update is out» (5.0)
 *
 *  Obsidian checks for plugin updates only when someone opens
 *  Community plugins and presses «Check for updates» — and most
 *  people never do, so fixes reached them months late or never.
 *  The plugin now looks by itself, twice a day at most, at the
 *  latest GitHub release, and says so: a line in the corner and a
 *  card on the Home tab, each with a button that opens the plugin's
 *  page in Community plugins — Obsidian's own «Update» button is
 *  there. The plugin never downloads or installs code itself.
 * ========================================================== */

const UPDATE_REPO = "swayinfo/elton-ai";
const UPDATE_EVERY = 12 * 60 * 60 * 1000;

/** Is version `a` newer than `b`? Plain numbers only: 5.0.10 > 5.0.9. */
function isNewerVersion(a, b) {
  const pa = String(a || "").split(".").map((x) => parseInt(x, 10) || 0);
  const pb = String(b || "").split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

class UpdateChecker {
  constructor(plugin) {
    this.plugin = plugin;
    this.latest = null;        // the newer manifest, once one is found
    this.listeners = new Set();
  }

  get s() { return this.plugin.settings; }
  get current() { return this.plugin.manifest.version; }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of [...this.listeners]) { try { fn(this); } catch { /* a closed screen */ } } }

  /**
   * The manifest of the latest release — the one whose files are really
   * there to install. The manifest on the main branch can run ahead of the
   * release; offering a version whose files are not out yet would fail.
   */
  async fetchLatest() {
    const urls = [
      `https://github.com/${UPDATE_REPO}/releases/latest/download/manifest.json`,
      `https://raw.githubusercontent.com/${UPDATE_REPO}/HEAD/manifest.json`,
    ];
    for (const url of urls) {
      try {
        const r = await requestUrl({ url, throw: false });
        if (r.status !== 200) continue;
        const m = typeof r.json === "object" && r.json ? r.json : JSON.parse(r.text);
        if (m && m.id === this.plugin.manifest.id && m.version) return m;
      } catch { /* next address */ }
    }
    return null;
  }

  /** Look, at most twice a day unless asked. Returns the newer manifest or null. */
  async check({ force = false } = {}) {
    const s = this.s;
    if (!force && Date.now() - (s.updateCheckAt || 0) < UPDATE_EVERY) {
      // Remembered from the last look: the card on Home still shows it.
      if (s.updateLatest && isNewerVersion(s.updateLatest, this.current) && !this.latest) {
        this.latest = { id: this.plugin.manifest.id, version: s.updateLatest, minAppVersion: s.updateMinApp || "" };
        this.emit();
      }
      return this.latest;
    }
    const m = await this.fetchLatest();
    s.updateCheckAt = Date.now();
    if (m && isNewerVersion(m.version, this.current) && this.fits(m)) {
      this.latest = m;
      s.updateLatest = m.version;
      s.updateMinApp = m.minAppVersion || "";
    } else {
      this.latest = null;
      s.updateLatest = "";
    }
    await this.plugin.saveSettings();
    this.emit();
    return this.latest;
  }

  /** A release that needs a newer Obsidian than this one is not offered. */
  fits(m) {
    const app = obsidian.apiVersion;
    return !m.minAppVersion || !app || !isNewerVersion(m.minAppVersion, app);
  }

  /** At startup: look, and say so once per version. */
  async startup() {
    if (this.s.updateCheck === false) return;
    const m = await this.check().catch(() => null);
    if (!m || this.s.updateToldFor === m.version) return;
    this.s.updateToldFor = m.version;
    await this.plugin.saveSettings();
    const n = new Notice(t("Elton AI {0} is out (you have {1}). Click to open the update.", m.version, this.current), 15000);
    try { n.noticeEl.onclick = () => this.install(); } catch { /* an older Notice */ }
  }

  /**
   * Open this plugin's page in Community plugins, where Obsidian's own
   * «Update» button is. The plugin never installs anything itself: the
   * developer policies forbid a plugin updating itself, and the person
   * should see and press the button that does it.
   */
  async install() {
    try {
      window.open("obsidian://show-plugin?id=" + encodeURIComponent(this.plugin.manifest.id));
      return true;
    } catch {
      this.openCommunityPlugins();
      return false;
    }
  }

  openCommunityPlugins() {
    try {
      this.plugin.app.setting.open();
      this.plugin.app.setting.openTabById("community-plugins");
    } catch { /* settings not available */ }
  }

  releaseUrl() {
    return `https://github.com/${UPDATE_REPO}/releases/` + (this.latest ? `tag/${this.latest.version}` : "latest");
  }
}

/** The card on the Home tab: what is out, and the button. */
function updateCard(c, plugin) {
  const U = plugin.updates;
  if (!U) return;
  const box = c.createDiv({ cls: "oa-upd is-hidden" });
  const paint = () => {
    if (!box.isConnected) return false;
    const m = U.latest;
    box.empty();
    box.toggleClass("is-hidden", !m);
    if (!m) return true;
    setIcon(box.createDiv({ cls: "oa-upd-icon" }), "download");
    const b = box.createDiv({ cls: "oa-upd-body" });
    b.createDiv({ cls: "oa-upd-title", text: t("Update available: {0}", m.version) });
    b.createDiv({ cls: "oa-upd-sub", text: t("You have {0}. The button opens the plugin page — press «Update» there. Your settings stay.", U.current) });
    const notes = b.createEl("a", { cls: "oa-upd-link", text: t("What changed"), href: U.releaseUrl() });
    notes.setAttr("target", "_blank");
    notes.setAttr("rel", "noopener");
    const go = box.createEl("button", { cls: "mod-cta", text: t("Update") });
    go.onclick = () => U.install();
    return true;
  };
  paint();
  const off = U.on(() => { if (!paint()) off(); });
  // Not forced: within twelve hours of the last look this only reads it back.
  if (plugin.settings.updateCheck !== false) U.check().catch(() => {});
}
