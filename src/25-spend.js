/* ============================================================
 *  What an answer cost
 *
 *  Every request to a model is money, and until now the only way
 *  to find out how much was to go and look at a balance page. So
 *  the assistant says it: tokens always, money where the provider
 *  makes it knowable.
 *
 *  Two ways of knowing, and the difference matters.
 *
 *  With your own key — OpenRouter or OpenAI — the response carries
 *  usage.cost and it is your money, so it is shown as it comes.
 *
 *  Through Elton AI the number that matters is not what the model
 *  charged upstream but what actually left your balance. So that
 *  is what is measured: the balance before against the balance
 *  after. It is the honest number for the person paying, and the
 *  pricing behind it stays where it belongs — on the server.
 * ========================================================== */

/** A turn's worth of tokens and, where known, money. */
class SpendTracker {
  constructor(plugin) {
    this.plugin = plugin;
    this.reset();
    // Balance in the account's own currency, as of the last look.
    this.balance = null;
    this.balanceAt = 0;
    // Totals for the session, so the panel can answer "how much today".
    this.session = { tokensIn: 0, tokensOut: 0, cost: 0, charged: 0, turns: 0 };
  }

  reset() {
    this.turn = { tokensIn: 0, tokensOut: 0, cost: 0, calls: 0, charged: null };
  }

  /** One call's usage block, folded into the turn. */
  add(usage) {
    if (!usage) return;
    const t = this.turn;
    t.calls++;
    t.tokensIn += Number(usage.prompt_tokens) || 0;
    t.tokensOut += Number(usage.completion_tokens) || 0;
    t.cost += Number(usage.cost) || 0;
  }

  /** Does this provider let us see money at all? */
  get knowsMoney() {
    const id = this.plugin.settings.provider;
    return id === "obsimind" || id === "openrouter";
  }

  /** Elton AI reports in the balance's own currency, not in dollars. */
  get viaBalance() {
    return this.plugin.settings.provider === "obsimind";
  }

  /** Read the balance, or null when this provider has none to read. */
  async readBalance() {
    if (!this.viaBalance) return null;
    try {
      const res = await this.plugin.ai.get("/v1/balance");
      const v = res && res.json && Number(res.json.balance);
      if (!Number.isFinite(v)) return null;
      this.balance = v;
      // The same answer says whether Unlimited is on: { until, fastUsedPct } or null.
      this.account = { plan: res.json.plan || null, unlim: res.json.unlim || null };
      this.balanceAt = Date.now();
      if (this.plugin.billing) this.plugin.billing.onAccount(this.account);
      return v;
    } catch {
      return null;
    }
  }

  /**
   * Before a turn: note where the balance stood, so the drop can be measured.
   *
   * Started, not waited for. The reading takes about half a second, and it was
   * half a second of silence in front of every answer — spent on a number
   * nobody sees until the answer is over. Nothing before the first model call
   * needs it; closeTurn does, and by then it has long since arrived.
   */
  openTurn() {
    this.reset();
    this._beforeAt = this.viaBalance ? this.readBalance() : Promise.resolve(null);
  }

  /**
   * After a turn: work out what it cost.
   *
   * A balance that went UP means a top-up landed mid-answer, and the
   * difference is then meaningless — better to show nothing than a number
   * that is wrong in the flattering direction.
   */
  async closeTurn() {
    const t = this.turn;
    if (this.viaBalance) {
      const before = await (this._beforeAt || Promise.resolve(null));
      const after = await this.readBalance();
      if (before != null && after != null && after <= before) {
        t.charged = before - after;
      }
    }
    const s = this.session;
    s.turns++;
    s.tokensIn += t.tokensIn;
    s.tokensOut += t.tokensOut;
    s.cost += t.cost;
    if (t.charged) s.charged += t.charged;
    return t;
  }

  /**
   * The line under an answer. Short on purpose — this is a footnote, not a
   * report, and an invoice under every reply is its own kind of noise.
   */
  line(turn = this.turn) {
    if (!turn || !turn.calls) return "";
    // With Unlimited the quick model has no meter, and a price under every
    // answer would say the opposite. Only a turn that did take credits —
    // a clever model, the voice — still gets its line.
    if (this.viaBalance && this.account && this.account.unlim && !(turn.charged > 0.004)) return "";
    const parts = [];
    if (this.viaBalance) {
      if (turn.charged != null) parts.push("−" + formatMoney(turn.charged, "₽"));
      if (this.balance != null) parts.push(t("{0} left", formatMoney(this.balance, "₽")));
    } else if (this.knowsMoney && turn.cost > 0) {
      parts.push("$" + formatMoney(turn.cost, ""));
    }
    parts.push(t("{0} tokens", turn.tokensIn + turn.tokensOut));
    if (turn.calls > 1) parts.push(t("{0} steps", turn.calls));
    return parts.join(" · ");
  }

  /**
   * With Unlimited on, did this answer still take credits because the chosen
   * model is not one the plan covers? Then the model's short name, else null.
   */
  paidOnUnlim(turn = this.turn) {
    if (!this.viaBalance || !this.account || !this.account.unlim || !turn || !(turn.charged > 0.004)) return null;
    const s = this.plugin.settings;
    const main = (s.models && s.models.obsimind) || PROVIDERS.obsimind.model;
    return UNLIM.free.includes(main) ? null : main.split("/").pop();
  }

  sessionLine() {
    const s = this.session;
    if (!s.turns) return t("Nothing spent yet this session.");
    const parts = [t("{0} answers", s.turns), t("{0} tokens", s.tokensIn + s.tokensOut)];
    if (this.viaBalance && s.charged) parts.push(formatMoney(s.charged, "₽"));
    else if (this.knowsMoney && s.cost) parts.push("$" + formatMoney(s.cost, ""));
    return parts.join(" · ");
  }
}

/**
 * Money, at a length a person can read.
 *
 * Sums here span five orders of magnitude — a one-word reply costs less than a
 * hundredth of a rouble, a long research turn costs several — and a fixed
 * number of decimals is wrong at one end or the other. So the precision
 * follows the size: never "0.00" for something that did cost, never
 * "12.340000" for something that plainly cost twelve.
 */
function formatMoney(value, suffix) {
  const n = Math.abs(Number(value) || 0);
  let s;
  if (n === 0) s = "0";
  else if (n < 0.01) s = n.toFixed(4);
  else if (n < 1) s = n.toFixed(3);
  else if (n < 100) s = n.toFixed(2);
  else s = n.toFixed(0);
  // Trailing zeros past the decimal point carry no information.
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return suffix ? s + " " + suffix : s;
}


/* ── The Elton AI account: Unlimited and top-ups ─────────────
   Both are paid on a Prodamus page that base.eltonlabs.org makes for this
   key. The key goes there and nowhere else; the page opens in the browser.
   Unlimited is a one-off payment for 30 days, never an auto-charge (the
   2026 law on subscriptions) — the person extends it when they want to. */
const BILLING_BASE = "https://base.eltonlabs.org";
const UNLIM = { price: 490, days: 30, credits: 300, model: "anthropic/claude-haiku-5.5",
  // Models with no meter under Unlimited (the proxy keeps the same list).
  free: ["anthropic/claude-haiku-5.5", "deepseek/deepseek-v4.1-flash"] };

class Billing {
  constructor(plugin) { this.plugin = plugin; }

  get key() { return String((this.plugin.settings.keys || {}).obsimind || "").trim(); }

  /**
   * The first time Unlimited is seen, answers move to the model it covers.
   *
   * The default answer model is a clever one that takes credits, so a new
   * subscriber kept paying per answer without knowing why — the switch sat on
   * the Home tab where nobody looked. Done once per person, with a way back
   * in the same message; after that the choice of model is theirs, and the
   * Home card says so if they pick one the plan does not cover.
   */
  onAccount(acc) {
    const s = this.plugin.settings;
    if (!acc || !acc.unlim || s.provider !== "obsimind" || s.unlimModelSet) return;
    s.models = s.models || {};
    const main = s.models.obsimind || PROVIDERS.obsimind.model;
    s.unlimModelSet = true;
    if (UNLIM.free.includes(main)) { this.plugin.saveSettings().catch(() => {}); return; }
    s.unlimPrevModel = main;
    s.models.obsimind = UNLIM.model;
    this.plugin.saveSettings().catch(() => {});
    const said = t("Unlimited is on: answers now come from {0}, with no meter.", UNLIM.model.split("/").pop());
    if (typeof document === "undefined" || !document.createDocumentFragment) { new Notice(said); return; }
    const f = document.createDocumentFragment();
    f.createDiv({ text: said });
    const back = f.createEl("button", { text: t("Back to {0}", main.split("/").pop()) });
    back.setCssStyles({ marginTop: "8px" });
    const n = new Notice(f, 15000);
    back.onclick = async () => {
      s.models.obsimind = main;
      await this.plugin.saveSettings();
      n.hide();
      new Notice(t("Answers come from {0} again.", main.split("/").pop()));
    };
  }

  /** { balance, unlim } from the proxy, or null when it cannot be read. */
  async status() {
    const sp = this.plugin.spend;
    if (!sp) return null;
    const balance = await sp.readBalance();
    if (balance == null) return null;
    return { balance, unlim: (sp.account && sp.account.unlim) || null };
  }

  /**
   * A payment page for "unlim" or a top-up of `amount` roubles.
   * Resolves to { url } or { error, min, max } — never throws for a refusal.
   */
  async link(kind, { amount, email } = {}) {
    if (!this.key) return { error: "no_key" };
    const body = { token: this.key };
    if (kind !== "unlim") body.amount = Math.round(Number(amount));
    if (email) body.email = String(email).trim();
    let res;
    try {
      res = await requestUrl({
        url: BILLING_BASE + (kind === "unlim" ? "/api/key/unlim" : "/api/key/topup-direct"),
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        throw: false,
      });
    } catch {
      return { error: "offline" };
    }
    const j = (res && res.json) || {};
    if (res.status === 200 && j.ok && j.url) return { url: j.url };
    return { error: j.error || "http_" + res.status, min: j.min, max: j.max };
  }

  /**
   * Look every few seconds until the money lands — the balance or the end
   * date moves — or a quarter of an hour passes. Returns a stop function.
   */
  watch(before, onChange, { every = 5000, upTo = 15 * 60 * 1000 } = {}) {
    const t0 = Date.now();
    let stopped = false;
    const was = before ? `${before.balance}|${before.unlim ? before.unlim.until : ""}` : "";
    const tick = async () => {
      if (stopped) return;
      const now = await this.status().catch(() => null);
      if (stopped) return;
      if (now && `${now.balance}|${now.unlim ? now.unlim.until : ""}` !== was) { stopped = true; onChange(now); return; }
      if (Date.now() - t0 < upTo) window.setTimeout(tick, every);
    };
    window.setTimeout(tick, every);
    return () => { stopped = true; };
  }
}

/** A refusal from base, in words. */
function billingErrorText(r) {
  switch (r && r.error) {
    case "no_key": return t("Paste the Elton AI key on the AI tab first.");
    case "bad_email": return t("That does not look like an e-mail.");
    case "email_taken": return t("This e-mail already belongs to another key. Use another one, or write to the bot.");
    case "bad_amount": return t("From {0} to {1} ₽.", r.min || 100, r.max || 50000);
    case "too_many": return t("Too many tries in an hour — try a bit later.");
    case "not_found": case "bad_token": return t("The key was not found. Check it on the AI tab.");
    case "offline": return t("No connection to base.eltonlabs.org. Is a VPN on? Try without it.");
    default: return t("The payment service did not answer. Try again in a minute.");
  }
}

/** "2027-02-09" → "9 февраля", in the interface language. */
function billingDay(iso) {
  const m = window.moment;
  return m ? m(iso, "YYYY-MM-DD").format("D MMMM") : String(iso);
}

/**
 * The account card on the Home tab: what there is and the two buttons.
 * `onPaid` redraws whatever else shows the balance.
 */
function accountCard(parent, plugin, onPaid) {
  const billing = plugin.billing;
  const root = parent.createDiv({ cls: "oa-ix oa-acct" });
  const head = root.createDiv({ cls: "oa-ix-head" });
  const mark = head.createDiv({ cls: "oa-ix-mark" });
  const ht = head.createDiv({ cls: "oa-ix-headtext" });
  const title = ht.createDiv({ cls: "oa-ix-title", text: t("Elton AI account") });
  const sub = ht.createDiv({ cls: "oa-ix-sub", text: t("Checking…") });
  const acts = root.createDiv({ cls: "oa-acct-acts" });
  const extra = root.createDiv({ cls: "oa-acct-extra" });
  // The bot says this at the payment step; the plugin said nothing. One
  // quiet line with the offer, under the buttons, for both kinds of payment.
  const legal = root.createDiv({ cls: "oa-acct-legal" });
  legal.appendText(t("By paying you accept the") + " ");
  legal.createEl("a", { text: t("offer"), href: "https://eltonlabs.org/legal/#unlim" });
  legal.appendText(".");
  setIcon(mark, "wallet");
  let st = null;
  let stopWatch = null;

  const draw = () => {
    acts.empty();
    extra.empty();
    if (!st) {
      title.setText(t("Elton AI account"));
      sub.setText(t("Could not read the account. Check the key on the AI tab."));
      return;
    }
    const credits = Math.max(0, Math.round(st.balance));
    if (st.unlim) {
      setIcon(mark, "infinity");
      title.setText(t("Unlimited until {0}", billingDay(st.unlim.until)));
      sub.setText(t("The quick model and the voice have no meter. For the clever models and pictures: {0} credits.", credits));
      if (st.unlim.fastUsedPct >= 80) {
        acts.createDiv({ cls: "oa-acct-note",
          text: t("This month {0}% of the fair limit is used. Past it the quick model takes credits too.", st.unlim.fastUsedPct) });
      }
      /* Unlimited covers the quick model, and the default for answers is a
         clever one — so a subscriber would go on paying for every answer
         without knowing why. Say so, with the switch right here. */
      const s = plugin.settings;
      const main = (s.models && s.models.obsimind) || PROVIDERS.obsimind.model;
      if (!UNLIM.free.includes(main)) {
        const note = acts.createDiv({ cls: "oa-acct-note" });
        note.setText(t("Answers now come from {0} — it takes credits. The quick model answers with no meter.", main.split("/").pop()));
        btn(t("Answer with the quick model"), true, async () => {
          s.models = s.models || {};
          s.models.obsimind = UNLIM.model;
          await plugin.saveSettings();
          new Notice(t("Answers now come from the quick model."));
          draw();
          if (onPaid) onPaid(st);
        });
      }
      btn(t("Extend for {0} days · {1} ₽", UNLIM.days, UNLIM.price), UNLIM.free.includes(main), () => pay("unlim"));
    } else {
      setIcon(mark, "wallet");
      title.setText(t("Balance: {0} credits", credits));
      sub.setText(t("Unlimited — the quick model and the voice with no meter, plus {0} credits for the clever models. {1} ₽ for {2} days, no auto-renewal.",
        UNLIM.credits, UNLIM.price, UNLIM.days));
      btn(t("Unlimited · {0} ₽", UNLIM.price), true, () => pay("unlim"));
    }
    btn(t("Top up"), false, chooseAmount);
  };

  function btn(text, cta, onClick) {
    const b = acts.createEl("button", { text, cls: cta ? "mod-cta" : "" });
    b.onclick = onClick;
    return b;
  }

  function chooseAmount() {
    extra.empty();
    const row = extra.createDiv({ cls: "oa-acct-amounts" });
    for (const a of [300, 500, 1000]) {
      row.createEl("button", { text: `${a} ₽` }).onclick = () => pay("topup", a);
    }
    const own = row.createEl("input", { type: "number", placeholder: t("Other") });
    own.min = "100";
    row.createEl("button", { text: t("Pay") }).onclick = () => {
      const v = Math.round(Number(own.value));
      if (v) pay("topup", v);
    };
  }

  async function pay(kind, amount, email) {
    extra.empty();
    const line = extra.createDiv({ cls: "oa-acct-note", text: t("Opening the payment page…") });
    const r = await billing.link(kind, { amount, email });
    if (r.url) {
      window.open(r.url);
      line.setText(t("The payment page is open in the browser. After you pay, this card updates by itself."));
      if (stopWatch) stopWatch();
      stopWatch = billing.watch(st, (now) => {
        st = now;
        new Notice(t("Payment received — thank you!"));
        draw();
        if (onPaid) onPaid(now);
      });
      return;
    }
    if (r.error === "no_email" || (email && (r.error === "bad_email" || r.error === "email_taken"))) {
      // Keys from the bot have no e-mail; the payment is credited by one.
      line.setText(email ? billingErrorText(r) : t("Your e-mail for the receipt — the payment is credited to the key by it."));
      const row = extra.createDiv({ cls: "oa-ix-try" });
      const input = row.createEl("input", { type: "email", placeholder: "name@mail.ru" });
      if (email) input.value = email;
      row.createEl("button", { text: t("Continue"), cls: "mod-cta" }).onclick = () => {
        if (input.value.trim()) pay(kind, amount, input.value.trim());
      };
      input.focus();
      return;
    }
    line.setText(billingErrorText(r));
  }

  billing.status().then((s) => { st = s; draw(); }).catch(() => draw());
  return { stop: () => stopWatch && stopWatch() };
}
