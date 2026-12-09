(() => {
  const config = window.FACHS_SPONSOR_CONFIG || {};
  const byId = id => document.getElementById(id);
  const form = byId("sponsor-form"), pay = byId("sponsor-payment"), status = byId("sponsor-status");
  const custom = byId("custom-amount"), customWrap = byId("custom-wrap"), testNote = byId("sponsor-test");
  const contact = byId("sponsor-contact"), thanks = byId("sponsor-thanks"), gif = byId("thanks-gif");
  const choices = [...form.querySelectorAll("[data-amount]")];
  const pendingKey = "fachs-payu-links-pending-v2";
  const returned = new URLSearchParams(location.search).has("payu_return") ||
    /^\/(?:sucess|success|payment-success|failure|payment-failure)\/?$/i.test(location.pathname);
  let amountChoice = "199", busy = false, enabled = false, pending = null, resumable = false, confirmed = false;
  function safeLink(value) {
    try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.port && ["pmny.in","payu.in","payumoney.com"].some(domain => url.hostname === domain || url.hostname.endsWith("." + domain)); } catch { return false; }
  }
  function message(text) { status.textContent = text; }
  function paise() {
    const raw = amountChoice === "custom" ? custom.value : amountChoice;
    if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(raw)) return null;
    const [rupees, fraction = ""] = raw.split(".");
    const amount = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
    return amount >= 100 && amount <= 10000000 ? amount : null;
  }
  function refresh() {
    const amount = paise();
    const locked = busy || Boolean(pending) || !enabled || confirmed;
    choices.forEach(button => { button.disabled = locked; });
    custom.disabled = amountChoice !== "custom" || locked;
    pay.disabled = busy || confirmed || (!pending && (!enabled || !amount));
    pay.textContent = busy ? "Please wait…" : pending ? (resumable ? "Continue to PayU" : "Check payment status") : amount ? "Support with ₹" + (amount / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "Enter an amount";
  }
  function remember(value) {
    if (value) sessionStorage.setItem(pendingKey, JSON.stringify(value));
    else sessionStorage.removeItem(pendingKey);
    pending = value;
    refresh();
  }
  async function request(path, body) {
    const response = await fetch(window.API_BASE + "/api/" + path, {
      method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined, credentials: "omit",
      signal: AbortSignal.timeout(65000), cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Payment service is unavailable.");
    return data;
  }
  function celebrate(result) {
    confirmed = true;
    remember(null);
    byId("sponsor-checkout").hidden = true;
    byId("sponsor-intro").hidden = true;
    byId("sponsor-advertise").hidden = true;
    byId("thanks-label").textContent = result.testMode ? "TEST PAYMENT CONFIRMED" : "PAYMENT CONFIRMED";
    byId("thanks-reference").textContent = (result.testMode ? "No real money was charged. " : "") + "Reference: " + result.payment_id;
    gif.src = "https://giphy.com/embed/TjSPQgowhhJdHgvnwA";
    thanks.hidden = false;
    const end = Date.now() + 15000;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      byId("thanks-countdown").textContent = "Returning to the sponsor page in " + seconds + " seconds.";
    }, 1000);
    setTimeout(() => { clearInterval(timer); location.replace("https://fachs.fit/sponsor.html"); }, 15000);
  }
  async function verify({ automatic = false } = {}) {
    if (!pending || busy || confirmed) return;
    busy = true; resumable = false; refresh();
    message("Verifying your payment. Please do not pay again.");
    try {
      const attempts = automatic && returned ? 4 : 1;
      for (let i = 0; i < attempts; i++) {
        try {
          const result = await request("payu/verify", pending);
          if (result.success === true) { celebrate(result); return; }
          if (result.failed === true) {
            remember(null);
            message("PayU confirmed the payment did not complete. You may try again.");
            return;
          }
          if (result.active === true && !returned) {
            resumable = true;
            message("Continue your existing payment securely through PayU.");
            return;
          }
        } catch { /* Retry briefly on the return page; do not treat unknown status as failure. */ }
        if (i + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 2500));
      }
      message("Payment confirmation is pending. Check status before paying again. Reference: " + pending.txnid);
    } finally { busy = false; refresh(); }
  }
  choices.forEach(button => button.addEventListener("click", () => {
    amountChoice = button.dataset.amount;
    choices.forEach(choice => choice.setAttribute("aria-pressed", String(choice === button)));
    customWrap.hidden = amountChoice !== "custom";
    refresh();
    if (amountChoice === "custom") custom.focus();
  }));
  custom.addEventListener("input", refresh);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || confirmed) return;
    if (pending) {
      if (resumable && safeLink(pending.paymentLink)) location.assign(pending.paymentLink);
      else await verify();
      return;
    }
    const amount = paise();
    if (!enabled || !amount) return;
    busy = true; refresh();
    message("Preparing secure PayU checkout…");
    try {
      const order = await request("payu/start", { amount });
      if (!safeLink(order.paymentLink) || order.pending?.amount !== amount || !order.pending?.txnid || !order.pending?.token) throw new Error("Invalid checkout response.");
      remember({ ...order.pending, paymentLink: order.paymentLink });
      location.assign(order.paymentLink);
    } catch (error) { busy = false; refresh(); message(error.message || "Unable to start checkout."); }
  });
  const email = config.contactEmail;
  if (typeof email === "string" && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) {
    contact.href = "mailto:" + email + contact.search; contact.textContent = email;
  }
  try {
    const stored = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
    if (stored?.txnid && stored?.token && Number.isSafeInteger(stored.amount) && safeLink(stored.paymentLink)) pending = stored;
  } catch { /* Do not start checkout unless its reference can be stored. */ }
  refresh();
  request("sponsor-status").then(data => {
    enabled = data.provider === "payu" && data.enabled === true;
    testNote.hidden = !data.testMode;
    if (returned && !pending) { enabled = false; message("No local payment reference found. If charged, contact FACHS before paying again."); }
    else if (!pending) message(enabled ? (data.testMode ? "Test checkout: no real money will be charged." : "Secure checkout by PayU · One-time payment") : "Payments are currently unavailable.");
    refresh();
    if (pending) void verify({ automatic: true });
  }).catch(() => {
    message(pending ? "Payment verification is pending. Check payment status." : "Unable to connect to payments. Refresh to try again.");
    refresh();
  });
})();
