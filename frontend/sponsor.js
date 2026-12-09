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
  const pendingKey = "fachs-sponsor-pending-v1";
  let amountChoice = "199";
  let busy = false;
  let enabled = false;
  let pending = null;
  let checkoutScript;
  function message(text) { status.textContent = text; }
  function paise() {
    const raw = amountChoice === "custom" ? custom.value : amountChoice;
    // Decimal parsing without floating-point rounding of user-entered amounts.
    if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(raw)) return null;
    const [rupees, fraction = ""] = raw.split(".");
    const amount = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
    return amount >= 100 && amount <= 10000000 ? amount : null;
  }
  function refresh() {
    const amount = paise();
    choices.forEach(button => { button.disabled = busy || Boolean(pending); });
    custom.disabled = amountChoice !== "custom" || busy || Boolean(pending);
    pay.disabled = busy || !enabled || !amount || Boolean(pending);
    pay.textContent = amount ? "Support with ₹" + (amount / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "Enter an amount";
    retry.hidden = !pending;
    retry.disabled = busy;
  }
  function remember(value) {
    pending = value;
    try {
      if (value) sessionStorage.setItem(pendingKey, JSON.stringify(value));
      else sessionStorage.removeItem(pendingKey);
    } catch { /* Still allow in-page verification when storage is unavailable. */ }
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
  function loadCheckout() {
    if (typeof window.Razorpay === "function") return Promise.resolve();
    if (checkoutScript) return checkoutScript;
    checkoutScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      const timer = setTimeout(() => { script.remove(); reject(new Error("Checkout could not load. Please try again.")); }, 15000);
      script.onload = () => { clearTimeout(timer); typeof window.Razorpay === "function" ? resolve() : reject(new Error("Checkout is unavailable.")); };
      script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error("Checkout could not load. Please try again.")); };
      document.head.appendChild(script);
    }).catch(error => { checkoutScript = undefined; throw error; });
    return checkoutScript;
  }
  async function verify() {
    if (!pending || busy) return;
    busy = true; refresh();
    message("Verifying your payment. Please do not pay again.");
    try {
      const result = await request("verify-payment", pending);
      if (result.success !== true) throw new Error("Payment has not been verified.");
      const reference = result.payment_id;
      remember(null);
      message((result.testMode ? "Test payment verified! No real money was charged." : "You’re part of the FACHS journey. Your contribution has been received and verified.") + " Reference: " + reference);
    } catch (error) {
      message((error.message || "Verification unavailable.") + " Use Retry payment verification, not a new payment. Reference: " + pending.razorpay_payment_id);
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
    if (!enabled || busy || pending || !amount) return;
    busy = true; refresh();
    message("Preparing secure checkout…");
    try {
      await loadCheckout();
      const order = await request("create-order", { amount, currency: "INR" });
      if (order.amount !== amount || order.currency !== "INR" || !order.order_id || !order.order_token || !order.key_id) throw new Error("Invalid order response.");
      testNote.hidden = !order.key_id.startsWith("rzp_test_");
      let callbackReceived = false;
      const checkout = new window.Razorpay({
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        name: "FACHS",
        description: "FACHS community contribution",
        order_id: order.order_id,
        theme: { color: "#17643a" },
        handler: response => {
          if (callbackReceived) return;
          callbackReceived = true;
          // Keep the original server-issued order and amount, not arbitrary callback IDs.
          if (response.razorpay_order_id !== order.order_id) {
            message("Unexpected payment order. Do not pay again; contact FACHS.");
            busy = true; refresh(); return;
          }
          remember({
            razorpay_order_id: order.order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
            order_token: order.order_token,
            amount: order.amount,
          });
          busy = false;
          void verify();
        },
        modal: { ondismiss: () => {
          if (callbackReceived || pending || !busy) return;
          busy = false; refresh();
          message("Checkout closed. If you were charged, check Razorpay before paying again.");
        } },
      });
      checkout.on("payment.failed", () => {
        if (!pending) message("Payment failed. You can retry in checkout or close it. If charged, check your payment status before paying again.");
      });
      checkout.open();
      message("Complete your payment in Razorpay Checkout.");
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
    if (stored && stored.razorpay_payment_id && stored.razorpay_order_id && stored.razorpay_signature && stored.order_token) pending = stored;
  } catch { /* Ignore inaccessible or invalid storage. */ }
  refresh();
  request("sponsor-status").then(data => {
    enabled = data.enabled === true;
    testNote.hidden = !data.testMode;
    if (!pending) message(enabled ? (data.testMode ? "Test checkout is available. No real money will be charged." : "Secure checkout by Razorpay · One-time payment") : "Payments are currently unavailable. Please check back later.");
    else message("A payment needs verification. Do not pay again; use Retry payment verification.");
    refresh();
  }).catch(() => { message(pending ? "Payment verification is pending. Use Retry payment verification." : "Unable to connect to payments. Refresh to try again."); refresh(); });
})();
