const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../frontend/sponsor.js"), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));
async function setup({ enabled = true, verifySuccess = true } = {}) {
  const el = () => ({ hidden: false, disabled: false, value: "", events: {}, addEventListener(name, cb) { this.events[name] = cb; }, setAttribute() {}, focus() {} });
  const ids = ["sponsor-form", "sponsor-payment", "sponsor-retry", "sponsor-status", "custom-amount", "custom-wrap", "sponsor-test", "sponsor-contact", "sponsor-contact-status"];
  const nodes = Object.fromEntries(ids.map(id => [id, el()]));
  const choices = ["49", "99", "199", "499", "999", "custom"].map(amount => Object.assign(el(), { dataset: { amount } }));
  nodes["sponsor-form"].querySelectorAll = () => choices;
  const requests = [], store = new Map();
  let options, failed;
  function Razorpay(opts) { options = opts; this.open = () => {}; this.on = (_event, cb) => { failed = cb; }; }
  const fetch = async (url, request) => {
    const body = request.body ? JSON.parse(request.body) : null;
    requests.push({ url, body });
    if (url.endsWith("/sponsor-status")) return { ok: true, json: async () => ({ enabled, testMode: true }) };
    if (url.endsWith("/create-order")) return { ok: true, json: async () => ({ amount: body.amount, currency: "INR", order_id: "order_ABC", order_token: "token", key_id: "rzp_test_example" }) };
    return { ok: verifySuccess, json: async () => verifySuccess ? { success: true, testMode: true, payment_id: "pay_XYZ" } : { error: "Pending capture" } };
  };
  vm.runInNewContext(source, { window: { API_BASE: "https://api.example.com", Razorpay }, document: { getElementById: id => nodes[id] }, sessionStorage: { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k) }, fetch, AbortSignal, setTimeout, clearTimeout });
  await tick();
  const submit = () => nodes["sponsor-form"].events.submit({ preventDefault() {} });
  return { nodes, choices, requests, submit, getOptions: () => options, fail: () => failed() };
}
test("unconfigured backend disables payment", async () => {
  const a = await setup({ enabled: false });
  assert.equal(a.nodes["sponsor-payment"].disabled, true);
  await a.submit();
  assert.equal(a.requests.length, 1);
});
test("custom decimal amount and successful checkout verification", async () => {
  const a = await setup();
  a.choices[5].events.click();
  a.nodes["custom-amount"].value = "1.23";
  a.nodes["custom-amount"].events.input();
  await a.submit();
  assert.equal(a.requests[1].body.amount, 123);
  assert.equal(a.getOptions().order_id, "order_ABC");
  a.getOptions().handler({ razorpay_order_id: "order_ABC", razorpay_payment_id: "pay_XYZ", razorpay_signature: "signature" });
  await tick();
  assert.equal(a.requests[2].body.order_token, "token");
  assert.match(a.nodes["sponsor-status"].textContent, /Test payment verified/);
});
test("dismissal permits retry and payment failure is visible", async () => {
  const a = await setup();
  await a.submit();
  a.fail();
  assert.match(a.nodes["sponsor-status"].textContent, /Payment failed/);
  a.getOptions().modal.ondismiss();
  assert.equal(a.nodes["sponsor-payment"].disabled, false);
});
test("failed verification prevents a second order and offers retry", async () => {
  const a = await setup({ verifySuccess: false });
  await a.submit();
  a.getOptions().handler({ razorpay_order_id: "order_ABC", razorpay_payment_id: "pay_XYZ", razorpay_signature: "signature" });
  await tick();
  assert.equal(a.nodes["sponsor-payment"].disabled, true);
  assert.equal(a.nodes["sponsor-retry"].hidden, false);
  assert.match(a.nodes["sponsor-status"].textContent, /Retry payment verification/);
});
