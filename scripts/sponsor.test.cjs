const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../frontend/sponsor.js"), "utf8");
function run(config) {
  const ids = ["sponsor-payment", "sponsor-status", "sponsor-contact", "sponsor-contact-status"];
  const elements = Object.fromEntries(ids.map(id => [id, { hidden: id === "sponsor-payment" || id === "sponsor-contact" }]));
  vm.runInNewContext(source, { window: { FACHS_SPONSOR_CONFIG: config }, document: { getElementById: id => elements[id] }, URL });
  return elements;
}
test("checkout and contact stay hidden without configuration", () => {
  const els = run({});
  assert.equal(els["sponsor-payment"].hidden, true);
  assert.equal(els["sponsor-status"].hidden, false);
  assert.equal(els["sponsor-contact"].hidden, true);
});
test("hosted checkout and contact are enabled with valid public configuration", () => {
  const els = run({ paymentUrl: "https://pages.razorpay.com/example", contactEmail: "support@example.com" });
  assert.equal(els["sponsor-payment"].href, "https://pages.razorpay.com/example");
  assert.equal(els["sponsor-payment"].hidden, false);
  assert.equal(els["sponsor-status"].hidden, true);
  assert.equal(els["sponsor-contact"].href, "mailto:support@example.com?subject=FACHS%20sponsorship");
});
test("untrusted payment links and malformed contact addresses are rejected", () => {
  for (const paymentUrl of ["javascript:alert(1)", "http://rzp.io/example", "https://pages.razorpay.com.evil.example/a", "https://user@rzp.io/a", "https://rzp.io/", "https://rzp.io:8443/a"]) {
    const els = run({ paymentUrl, contactEmail: "a@example.com?bcc=other@example.com" });
    assert.equal(els["sponsor-payment"].hidden, true);
    assert.equal(els["sponsor-contact"].hidden, true);
  }
});
