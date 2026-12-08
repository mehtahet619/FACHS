import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { digest, matchesDigest, sponsorOrderToken } from "../modules/sponsorship/routes";

describe("Razorpay sponsorship signatures", () => {
  const key = "unit-test-only";
  it("implements HMAC-SHA256 over the original order and payment IDs", () => {
    const msg = "order_ABC|pay_XYZ";
    const expected = createHmac("sha256", key).update(msg).digest("hex");
    expect(digest(key, msg)).toBe(expected);
    expect(matchesDigest(expected, expected)).toBe(true);
    expect(matchesDigest(expected, expected.toUpperCase())).toBe(true);
    expect(matchesDigest(expected, digest(key, "order_OTHER|pay_XYZ"))).toBe(false);
    expect(matchesDigest(expected, "invalid")).toBe(false);
  });
  it("binds server-issued order token to amount and order ID", () => {
    const token = sponsorOrderToken(key, "order_ABC", 19900);
    expect(matchesDigest(token, sponsorOrderToken(key, "order_ABC", 19900))).toBe(true);
    expect(matchesDigest(token, sponsorOrderToken(key, "order_ABC", 100))).toBe(false);
    expect(matchesDigest(token, sponsorOrderToken(key, "order_OTHER", 19900))).toBe(false);
    expect(matchesDigest(token, digest(key, "order_ABC|pay_XYZ"))).toBe(false);
  });
});
