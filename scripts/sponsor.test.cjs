const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../frontend/sponsor.js"), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));
const pending = { txnid: "sp123", amount: 123, token: "example", paymentLink: "https://pp72.pmny.in/example" };
async function setup({ enabled = true, testMode = true, stored = null, verify = "success" } = {}) {
  const el = () => ({ hidden: false, disabled: false, value: "", events: {}, children: [],
    addEventListener(name, cb) { this.events[name] = cb; }, setAttribute() {}, focus() {},
    appendChild(child) { this.children.push(child); }, submit() { this.submitted = true; } });
  const ids = ["sponsor-form", "sponsor-payment", "sponsor-retry", "sponsor-status", "custom-amount", "custom-wrap", "sponsor-test", "sponsor-contact", "sponsor-resume", "sponsor-name", "sponsor-email", "sponsor-phone"];
  const nodes = Object.fromEntries(ids.map(id => [id, el()]));
  const choices = ["49", "99", "199", "499", "999", "custom"].map(amount => Object.assign(el(), { dataset: { amount } }));
  nodes["sponsor-form"].querySelectorAll = () => choices;
  nodes["sponsor-form"].reportValidity = () => true;
  nodes["sponsor-name"].value = "Ada";
  nodes["sponsor-email"].value = "ada@example.com";
  nodes["sponsor-phone"].value = "9999999999";
  const requests = [], store = new Map(), body = el();
  let redirect;
  if (stored) store.set("fachs-payu-links-pending-v2", JSON.stringify(stored));
  const fetch = async (url, options) => {
    const data = options.body ? JSON.parse(options.body) : null;
    requests.push({ url, data });
    if (url.endsWith("/sponsor-status")) return { ok: true, json: async () => ({ provider: "payu", enabled, testMode }) };
    if (url.endsWith("/payu/start")) return { ok: true, json: async () => ({ paymentLink: pending.paymentLink, pending: { txnid: pending.txnid, token: pending.token, amount: data.amount } }) };
    return { ok: verify !== "pending", json: async () => verify === "success" ? { success: true, testMode, payment_id: "123" } : verify === "failed" ? { failed: true } : { error: "Still pending" } };
  };
  vm.runInNewContext(source, { window: { API_BASE: "https://api.example.com" }, document: { getElementById: id => nodes[id], createElement: el, body }, location: { search: "", pathname: "/sponsor", assign: url => { redirect = url; } }, history: { replaceState() {} }, URL, URLSearchParams, sessionStorage: { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k) }, fetch, AbortSignal });
  await tick(); await tick();
  return { nodes, choices, requests, store, body, getRedirect: () => redirect, submit: () => nodes["sponsor-form"].events.submit({ preventDefault() {} }) };
}
test("unconfigured checkout stays disabled", async () => {
  const a = await setup({ enabled: false });
  assert.equal(a.nodes["sponsor-payment"].disabled, true);
  await a.submit(); assert.equal(a.requests.length, 1);
});
test("creates a single-use payment link and saves transaction reference", async () => {
  const a = await setup();
  a.choices[5].events.click(); a.nodes["custom-amount"].value = "1.23"; a.nodes["custom-amount"].events.input();
  await a.submit();
  assert.equal(a.requests[1].data.amount, 123);
  assert.equal(a.getRedirect(), pending.paymentLink);
  assert.equal(a.store.get("fachs-payu-links-pending-v2"), JSON.stringify(pending));
  assert.equal(a.nodes["sponsor-payment"].disabled, true);
});
test("return verifies with server and clears the pending reference", async () => {
  const a = await setup({ stored: pending, testMode: false });
  assert.match(a.nodes["sponsor-status"].textContent, /contribution is verified/);
  assert.equal(a.store.size, 0);
  assert.equal(a.nodes["sponsor-test"].hidden, true);
});
test("pending verification blocks duplicate checkout", async () => {
  const a = await setup({ stored: pending, verify: "pending" });
  assert.equal(a.nodes["sponsor-payment"].disabled, true);
  assert.equal(a.nodes["sponsor-retry"].hidden, false);
  assert.match(a.nodes["sponsor-status"].textContent, /Retry verification/);
});
test("confirmed failed payment permits another attempt", async () => {
  const a = await setup({ stored: pending, verify: "failed" });
  assert.equal(a.nodes["sponsor-payment"].disabled, false);
  assert.equal(a.store.size, 0);
});
