import { describe, expect, it } from "vitest";
import { orderToken, equalToken, paidLink, safePaymentUrl, reconciledPayment } from "../modules/sponsorship/routes";

describe("PayU OAuth payment links", () => {
  it("binds signed reference to invoice, amount and mode", () => {
    const token = orderToken("example", "sp123", 19900, "live");
    expect(equalToken(token, orderToken("example", "sp123", 19900, "live"))).toBe(true);
    expect(equalToken(token, orderToken("example", "sp123", 100, "live"))).toBe(false);
    expect(equalToken(token, orderToken("example", "sp124", 19900, "live"))).toBe(false);
    expect(equalToken(token, orderToken("example", "sp123", 19900, "test"))).toBe(false);
  });
  it("requires matching paid invoice and full collected amount", () => {
    const link = { invoiceNumber: "sp123", totalAmount: 199, totalAmountCollected: 199, status: "paid" };
    expect(paidLink(link, "sp123", 19900)).toBe(true);
    expect(paidLink(link, "sp124", 19900)).toBe(false);
    expect(paidLink({ ...link, status: "active" }, "sp123", 19900)).toBe(false);
    expect(paidLink({ ...link, totalAmountCollected: 1 }, "sp123", 19900)).toBe(false);
  });
  it("reconciles an expired single-use link using a successful transaction and matching collection", () => {
    const link = { invoiceNumber: "sp123", totalAmount: 2, totalAmountCollected: 2, status: "expired", active: false, isPartialPaymentAllowed: false };
    const success = [{ transactionId: "123456789", status: "success" }];
    expect(reconciledPayment(link, "sp123", 200, success)).toBe("123456789");
    expect(reconciledPayment(link, "sp456", 200, success)).toBeNull();
    expect(reconciledPayment(link, "sp123", 19900, success)).toBeNull();
    expect(reconciledPayment({ ...link, totalAmountCollected: 0 }, "sp123", 200, success)).toBeNull();
    expect(reconciledPayment({ ...link, isPartialPaymentAllowed: true }, "sp123", 200, success)).toBeNull();
    expect(reconciledPayment(link, "sp123", 200, [{ transactionId: "123456789", status: "pending" }])).toBeNull();
    expect(reconciledPayment(link, "sp123", 200, [])).toBeNull();
    expect(reconciledPayment(link, "sp123", 200, [...success, { transactionId: "456", status: "success" }])).toBeNull();
  });
  it("restricts checkout URL to HTTPS PayU domains", () => {
    expect(safePaymentUrl("http://pp72.pmny.in/example")).toBe("https://pp72.pmny.in/example");
    expect(() => safePaymentUrl("https://pmny.in.attacker.example")).toThrow();
    expect(() => safePaymentUrl("https://user@pmny.in")).toThrow();
  });
});
