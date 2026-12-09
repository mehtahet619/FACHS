const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../frontend/sponsor.js"), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));
const pending = { txnid: "sp123", amount: 123, token: "example", paymentLink: "https://pp72.pmny.in/example" };
async function setup({ enabled = true, testMode = true, stored = null, verify = "success", pathname = "/sponsor.html", search = "" } = {}) {
  const el = () => ({ hidden: false, disabled: false, value: "", events: {}, addEventListener(name, cb) { this.events[name] = cb; }, setAttribute() {}, focus() {} });
  const ids = ["sponsor-form", "sponsor-payment", "sponsor-status", "custom-amount", "custom-wrap", "sponsor-test", "sponsor-contact", "sponsor-thanks", "thanks-gif", "sponsor-checkout", "sponsor-intro", "sponsor-advertise", "thanks-label", "thanks-reference", "thanks-countdown"];
  const nodes = Object.fromEntries(ids.map(id => [id, el()]));
  nodes["sponsor-thanks"].hidden = true;
  const choices = ["49", "99", "199", "499", "999", "custom"].map(amount => Object.assign(el(), { dataset: { amount } }));
  nodes["sponsor-form"].querySelectorAll = () => choices;
  const requests = [], store = new Map(), timers = [];
  let redirect;
  if (stored) store.set("fachs-payu-links-pending-v2", JSON.stringify(stored));
  const fetch = async (url, options) => {
    const data = options.body ? JSON.parse(options.body) : null;
    requests.push({ url, data });
    if (url.endsWith("/sponsor-status")) return { ok: true, json: async () => ({ provider: "payu", enabled, testMode }) };
    if (url.endsWith("/payu/start")) return { ok: true, json: async () => ({ paymentLink: pending.paymentLink, pending: { txnid: pending.txnid, token: pending.token, amount: data.amount } }) };
    return { ok: verify !== "pending", json: async () => verify === "success" ? { success: true, testMode, payment_id: "123" } : verify === "failed" ? { failed: true } : verify === "active" ? { active: true } : { error: "Still pending" } };
  };
  vm.runInNewContext(source, {
    window: { API_BASE: "https://api.example.com" }, document: { getElementById: id => nodes[id] },
    location: { search, pathname, assign: url => { redirect = url; }, replace: url => { redirect = url; } },
    URL, URLSearchParams, sessionStorage: { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k) },
    fetch, AbortSignal, setInterval: () => 1, clearInterval() {}, setTimeout: (fn, ms) => { if (ms === 15000) timers.push({ fn, ms }); else fn(); }
  });
  await tick(); await tick();
  return { nodes, choices, requests, store, timers, getRedirect: () => redirect, submit: () => nodes["sponsor-form"].events.submit({ preventDefault() {} }) };
}
test("unconfigured checkout stays disabled", async () => {
  const a = await setup({ enabled: false });
  assert.equal(a.nodes["sponsor-payment"].disabled, true);
  await a.submit(); assert.equal(a.requests.length, 1);
});
test("support button redirects directly to the single-use PayU link", async () => {
  const a = await setup();
  a.choices[5].events.click(); a.nodes["custom-amount"].value = "1.23"; a.nodes["custom-amount"].events.input();
  await a.submit();
  assert.equal(a.requests[1].data.amount, 123);
  assert.equal(a.getRedirect(), pending.paymentLink);
  assert.equal(a.store.get("fachs-payu-links-pending-v2"), JSON.stringify(pending));
  assert.equal(a.nodes["sponsor-payment"].disabled, true);
});
test("legacy success path verifies payment, shows GIF, and returns after 15 seconds", async () => {
  const a = await setup({ stored: pending, testMode: false, pathname: "/sucess" });
  assert.equal(a.nodes["sponsor-thanks"].hidden, false);
  assert.equal(a.nodes["sponsor-checkout"].hidden, true);
  assert.equal(a.nodes["thanks-gif"].src, "https://giphy.com/embed/TjSPQgowhhJdHgvnwA");
  assert.match(a.nodes["thanks-reference"].textContent, /123/);
  assert.equal(a.store.size, 0);
  assert.equal(a.timers.length, 1);
  assert.equal(a.timers[0].ms, 15000);
  a.timers[0].fn();
  assert.equal(a.getRedirect(), "https://fachs.fit/sponsor.html");
});
test("pending verification never celebrates or creates another link", async () => {
  const a = await setup({ stored: pending, verify: "pending", search: "?payu_return=1" });
  assert.equal(a.nodes["sponsor-thanks"].hidden, true);
  assert.equal(a.nodes["sponsor-payment"].textContent, "Check payment status");
  assert.equal(a.nodes["sponsor-payment"].disabled, false);
  await a.submit();
  assert.equal(a.requests.filter(r => r.url.endsWith("/payu/start")).length, 0);
  assert.equal(a.timers.length, 0);
});
test("existing active link can be resumed with the same single action", async () => {
  const a = await setup({ stored: pending, verify: "active" });
  assert.equal(a.nodes["sponsor-payment"].textContent, "Continue to PayU");
  await a.submit();
  assert.equal(a.getRedirect(), pending.paymentLink);
  assert.equal(a.requests.filter(r => r.url.endsWith("/payu/start")).length, 0);
});
test("a success URL alone cannot display confirmation", async () => {
  const a = await setup({ pathname: "/success" });
  assert.equal(a.nodes["sponsor-thanks"].hidden, true);
  assert.equal(a.nodes["sponsor-payment"].disabled, true);
  assert.equal(a.timers.length, 0);
});
