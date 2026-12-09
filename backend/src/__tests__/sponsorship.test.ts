import { describe, expect, it } from "vitest";
import { orderToken, equalToken, paidLink, safePaymentUrl } from "../modules/sponsorship/routes";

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
  it("restricts checkout URL to HTTPS PayU domains", () => {
    expect(safePaymentUrl("http://pp72.pmny.in/example")).toBe("https://pp72.pmny.in/example");
    expect(() => safePaymentUrl("https://pmny.in.attacker.example")).toThrow();
    expect(() => safePaymentUrl("https://user@pmny.in")).toThrow();
  });
});
