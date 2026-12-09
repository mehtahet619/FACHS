import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const sponsorshipRouter = Router();
const limiter = rateLimit({ windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false });
const amountSchema = z.number().int().min(100).max(10_000_000);
const transactionSchema = z.string().regex(/^sp[a-f0-9]{20}$/);
const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
const createSchema = z.object({ amount: amountSchema });
const verifySchema = z.object({ txnid: transactionSchema, amount: amountSchema, token: tokenSchema });
const tokenResponse = z.object({ access_token: z.string().min(1), expires_in: z.coerce.number().positive() });
const linkResponse = z.object({ status: z.coerce.number(), result: z.object({
  invoiceNumber: z.string(), paymentLink: z.string().optional(), totalAmount: z.coerce.number(),
  totalAmountCollected: z.coerce.number().optional(), status: z.string().optional(), active: z.boolean().optional(),
  isPartialPaymentAllowed: z.boolean().optional(),
}).nullable() });
const returnUrl = "https://fachs.fit/sponsor.html?payu_return=1";
const callbackUrl = "https://adaptive-fit-api.onrender.com/api/payu/return";
function credentials() {
  const clientId = process.env.PAYU_CLIENT_ID?.trim();
  const secret = process.env.PAYU_CLIENT_SECRET?.trim();
  const merchantId = process.env.PAYU_MERCHANT_ID?.trim();
  const mode = process.env.PAYU_MODE;
  if (!clientId || !secret || !merchantId || (mode !== "test" && mode !== "live")) return null;
  return { clientId, secret, merchantId, mode, enabled: mode === "test" || process.env.PAYU_SUPPORT_APPROVED === "true" };
}
type Credentials = NonNullable<ReturnType<typeof credentials>>;
let cached: { token: string; expires: number; mode: string; clientId: string } | undefined;
let inflight: Promise<string> | undefined;
async function accessToken(auth: Credentials): Promise<string> {
  if (cached && cached.expires > Date.now() + 60000 && cached.mode === auth.mode && cached.clientId === auth.clientId) return cached.token;
  if (inflight) return inflight;
  inflight = (async () => {
    const base = auth.mode === "live" ? "https://accounts.payu.in" : "https://uat-accounts.payu.in";
    const response = await fetch(base + "/oauth/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: auth.clientId, client_secret: auth.secret, grant_type: "client_credentials", scope: "create_payment_links read_payment_links" }),
      redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("PayU OAuth failed");
    const token = tokenResponse.parse(await response.json());
    cached = { token: token.access_token, expires: Date.now() + token.expires_in * 1000, mode: auth.mode, clientId: auth.clientId };
    return cached.token;
  })();
  try { return await inflight; } finally { inflight = undefined; }
}
async function payu(auth: Credentials, path: string, body?: object) {
  const base = auth.mode === "live" ? "https://oneapi.payu.in" : "https://uatoneapi.payu.in";
  const response = await fetch(base + "/payment-links" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + await accessToken(auth), merchantId: auth.merchantId, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined, redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401) cached = undefined;
  if (!response.ok) throw new Error("PayU request failed");
  const result = linkResponse.parse(await response.json());
  if (result.status !== 0 || !result.result) throw new Error("PayU rejected request");
  return result.result;
}
export function orderToken(secret: string, txnid: string, amount: number, mode: string): string {
  return createHmac("sha256", secret).update(["fachs-payu-links-v1", mode, txnid, amount].join("|")).digest("hex");
}
export function equalToken(expected: string, actual: string): boolean {
  if (!tokenSchema.safeParse(expected).success || !tokenSchema.safeParse(actual).success) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex"));
}
export function paidLink(link: { invoiceNumber: string; totalAmount: number; totalAmountCollected?: number; status?: string; isPartialPaymentAllowed?: boolean }, txnid: string, amount: number): boolean {
  return link.invoiceNumber === txnid && Math.round(link.totalAmount * 100) === amount &&
    link.status?.toLowerCase() === "paid" && link.totalAmountCollected !== undefined &&
    Math.round(link.totalAmountCollected * 100) === amount && link.isPartialPaymentAllowed !== true;
}
export function safePaymentUrl(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port ||
      !["pmny.in", "payu.in", "payumoney.com"].some(domain => url.hostname === domain || url.hostname.endsWith("." + domain))) throw new Error("Invalid PayU URL");
  url.protocol = "https:";
  return url.toString();
}
sponsorshipRouter.get("/sponsor-status", limiter, (_req, res) => {
  const auth = credentials();
  return res.json({ provider: "payu", enabled: Boolean(auth?.enabled), testMode: auth?.mode === "test" });
});
sponsorshipRouter.post("/payu/start", limiter, async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid contribution amount." });
  const auth = credentials();
  if (!auth?.enabled) return res.status(503).json({ error: "PayU payments are not configured." });
  const { amount } = parsed.data;
  const txnid = "sp" + randomBytes(10).toString("hex");
  try {
    const link = await payu(auth, "/", {
      subAmount: amount / 100, currency: "INR", description: "FACHS voluntary community support", source: "API",
      invoiceNumber: txnid, isPartialPaymentAllowed: false, isAmountFilledByCustomer: false, maxPaymentsAllowed: 1,
      viaEmail: false, viaSms: false, viaWhatsapp: false,
      successURL: callbackUrl, failureURL: callbackUrl, successUrl: callbackUrl, failureUrl: callbackUrl,
    });
    if (link.invoiceNumber !== txnid || Math.round(link.totalAmount * 100) !== amount || !link.paymentLink || link.active !== true) throw new Error("Invalid link");
    return res.status(201).json({ paymentLink: safePaymentUrl(link.paymentLink), pending: { txnid, amount, token: orderToken(auth.secret, txnid, amount, auth.mode) } });
  } catch { return res.status(502).json({ error: "PayU could not create a payment link. Please contact FACHS if this persists." }); }
});
sponsorshipRouter.post("/payu/return", limiter, express.urlencoded({ extended: false, limit: "32kb" }), (_req, res) => res.redirect(303, returnUrl));
sponsorshipRouter.get("/payu/return", limiter, (_req, res) => res.redirect(303, returnUrl));
sponsorshipRouter.post("/payu/verify", limiter, async (req, res) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid payment reference." });
  const auth = credentials();
  if (!auth) return res.status(503).json({ error: "Payment verification unavailable." });
  const { txnid, amount, token } = parsed.data;
  if (!equalToken(orderToken(auth.secret, txnid, amount, auth.mode), token)) return res.status(400).json({ error: "Invalid payment reference. Contact FACHS before paying again." });
  try {
    const link = await payu(auth, "/" + encodeURIComponent(txnid));
    if (paidLink(link, txnid, amount)) return res.json({ success: true, payment_id: txnid, amount, testMode: auth.mode === "test" });
    if (link.invoiceNumber === txnid && Math.round(link.totalAmount * 100) === amount && link.status?.toLowerCase() === "active" && link.active === true && link.totalAmountCollected === 0) return res.json({ success: false, active: true });
    // An active or expired link is not proof that a bank transaction failed.
    return res.status(409).json({ error: "Payment is not confirmed. Check your original payment link or retry verification." });
  } catch { return res.status(503).json({ error: "PayU verification unavailable. Do not pay again." }); }
});
