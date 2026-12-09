(() => {
  const config = window.FACHS_SPONSOR_CONFIG || {};
  const form = document.getElementById("sponsor-form");
  const pay = document.getElementById("sponsor-payment");
  const retry = document.getElementById("sponsor-retry");
  const status = document.getElementById("sponsor-status");
  const custom = document.getElementById("custom-amount");
  const customWrap = document.getElementById("custom-wrap");
  const choices = [...form.querySelectorAll("[data-amount]")];
  const testNote = document.getElementById("sponsor-test");
  const contact = document.getElementById("sponsor-contact");
  const inputs = ["sponsor-name", "sponsor-email", "sponsor-phone"].map(id => document.getElementById(id));
  const pendingKey = "fachs-payu-pending-v1";
  let amountChoice = "199", busy = false, enabled = false, pending = null;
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
    const locked = busy || Boolean(pending) || !enabled;
    choices.forEach(button => { button.disabled = locked; });
    inputs.forEach(input => { input.disabled = locked; });
    custom.disabled = amountChoice !== "custom" || locked;
    pay.disabled = locked || !amount;
    pay.textContent = amount ? "Support with ₹" + (amount / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "Enter an amount";
    retry.hidden = !pending;
    retry.disabled = busy;
  }
  function remember(value) {
    if (value) sessionStorage.setItem(pendingKey, JSON.stringify(value));
    else sessionStorage.removeItem(pendingKey);
    pending = value;
    refresh();
  }
  async function request(path, body) {
    const response = await fetch(window.API_BASE + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "omit",
      signal: AbortSignal.timeout(65000),
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Payment service is unavailable.");
    return data;
  }
  async function verify() {
    if (!pending || busy) return;
    busy = true; refresh();
    message("Verifying your payment. Please do not pay again.");
    try {
      const result = await request("payu/verify", pending);
      if (result.success === true) {
        const reference = result.payment_id;
        remember(null);
        message((result.testMode ? "Test payment verified. No real money was charged." : "Thank you for supporting FACHS! Your contribution is verified.") + " Reference: " + reference);
      } else if (result.failed === true) {
        remember(null);
        message("PayU confirmed that the payment failed or was cancelled. You may try again.");
      } else {
        throw new Error("Payment is not confirmed.");
      }
    } catch (error) {
      message((error.message || "Verification unavailable.") + " Retry verification before making another payment. Reference: " + (pending?.txnid || ""));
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
  retry.addEventListener("click", () => void verify());
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const amount = paise();
    if (!enabled || busy || pending || !amount || !form.reportValidity()) return;
    const [firstname, email, phone] = inputs.map(input => input.value.trim());
    busy = true; refresh();
    message("Preparing secure PayU checkout…");
    try {
      const order = await request("payu/start", { amount, firstname, email, phone });
      if (!["https://secure.payu.in/_payment", "https://test.payu.in/_payment"].includes(order.action) ||
          order.pending?.amount !== amount || order.fields?.txnid !== order.pending?.txnid ||
          !order.pending?.token || !order.fields?.hash) throw new Error("Invalid checkout response.");
      const checkout = document.createElement("form");
      checkout.method = "POST";
      checkout.action = order.action;
      checkout.hidden = true;
      for (const [name, value] of Object.entries(order.fields)) {
        const field = document.createElement("input");
        field.type = "hidden"; field.name = name; field.value = String(value);
        checkout.appendChild(field);
      }
      // Persist only the signed order reference, never the customer's contact details.
      remember(order.pending);
      document.body.appendChild(checkout);
      checkout.submit();
    } catch (error) {
      busy = false; refresh();
      message(error.message || "Unable to start checkout.");
    }
  });
  const email = config.contactEmail;
  if (typeof email === "string" && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) {
    contact.href = "mailto:" + email + contact.search;
    contact.textContent = email;
  }
  try {
    const stored = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
    if (stored?.txnid && stored?.token && Number.isSafeInteger(stored.amount)) pending = stored;
  } catch { /* Checkout cannot start unless its reference can be saved. */ }
  const returned = new URLSearchParams(location.search).has("payu_return");
  if (returned) history.replaceState(null, "", location.pathname);
  refresh();
  request("sponsor-status").then(data => {
    enabled = data.provider === "payu" && data.enabled === true;
    testNote.hidden = !data.testMode;
    if (!pending) message(returned ? "No local payment reference found. If charged, contact FACHS before paying again." : enabled ? (data.testMode ? "Test checkout: no real money will be charged." : "Secure checkout by PayU · One-time payment") : "Payments are currently unavailable.");
    else message("A payment needs verification. Do not pay again; use Retry payment verification.");
    if (returned && !pending) enabled = false;
    refresh();
    if (pending) void verify();
  }).catch(() => {
    message(pending ? "Payment verification is pending. Use Retry payment verification." : "Unable to connect to payments. Refresh to try again.");
    refresh();
  });
})();
