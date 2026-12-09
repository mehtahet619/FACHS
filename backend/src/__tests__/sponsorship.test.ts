import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { paymentHash, orderToken, equalToken, capturedPayment } from "../modules/sponsorship/routes";

describe("PayU sponsorship", () => {
  const salt = "example-only";
  it("uses the documented SHA-512 request field sequence", () => {
    const fields = { key: "key", txnid: "sp123", amount: "199.00", productinfo: "Support", firstname: "Ada", email: "ada@example.com" };
    const expected = createHash("sha512").update("key|sp123|199.00|Support|Ada|ada@example.com|||||||||||example-only").digest("hex");
    expect(paymentHash(fields, salt)).toBe(expected);
  });
  it("binds the transaction, amount and environment", () => {
    const token = orderToken(salt, "sp123", 19900, "test");
    expect(equalToken(token, orderToken(salt, "sp123", 19900, "test"))).toBe(true);
    expect(equalToken(token, orderToken(salt, "sp123", 200, "test"))).toBe(false);
    expect(equalToken(token, orderToken(salt, "sp456", 19900, "test"))).toBe(false);
    expect(equalToken(token, orderToken(salt, "sp123", 19900, "live"))).toBe(false);
    expect(equalToken(token, "invalid")).toBe(false);
  });
  it("confirms only a matching captured payment", () => {
    const payment = { txnid: "sp123", amt: "199.00", status: "success", unmappedstatus: "captured" };
    expect(capturedPayment(payment, "sp123", 19900)).toBe(true);
    expect(capturedPayment(payment, "sp456", 19900)).toBe(false);
    expect(capturedPayment(payment, "sp123", 200)).toBe(false);
    expect(capturedPayment({ ...payment, unmappedstatus: "auth" }, "sp123", 19900)).toBe(false);
    expect(capturedPayment({ ...payment, status: "failure" }, "sp123", 19900)).toBe(false);
  });
});
