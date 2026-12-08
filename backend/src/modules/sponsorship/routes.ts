import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const sponsorshipRouter = Router();
const sponsorshipLimiter = rateLimit({ windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false });

const MIN_AMOUNT = 100;
const MAX_AMOUNT = 10_000_000; // INR 100,000; deliberate limit for voluntary support.
const orderId = z.string().regex(/^order_[A-Za-z0-9]+$/).max(80);
const paymentId = z.string().regex(/^pay_[A-Za-z0-9]+$/).max(80);
const hexDigest = z.string().regex(/^[a-fA-F0-9]{64}$/);
const createSchema = z.object({
  amount: z.number().int().min(MIN_AMOUNT).max(MAX_AMOUNT),
  currency: z.literal("INR").default("INR"),
  receipt: z.string().max(40).optional(),
});
const verifySchema = z.object({
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: hexDigest,
  order_token: hexDigest,
  amount: z.number().int().min(MIN_AMOUNT).max(MAX_AMOUNT),
});
const orderSchema = z.object({
  id: orderId, amount: z.number().int(), currency: z.literal("INR"),
});
const paymentSchema = z.object({
  id: paymentId, order_id: orderId, amount: z.number().int(),
  currency: z.literal("INR"), status: z.string(), amount_refunded: z.number().int(),
});

function credentials() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  return keyId && secret ? { keyId, secret } : null;
}
type Credentials = NonNullable<ReturnType<typeof credentials>>;

export function digest(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}
export function matchesDigest(expected: string, supplied: string): boolean {
  if (!hexDigest.safeParse(supplied).success || !hexDigest.safeParse(expected).success) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(supplied, "hex"));
}
// Stateless proof binds the order and amount to this server's sponsorship flow,
// including across multiple backend instances or restarts. It is not a payment proof.
export function sponsorOrderToken(secret: string, id: string, amount: number): string {
  return digest(secret, "fachs-sponsor:v1|" + id + "|" + amount + "|INR");
}

class RazorpayError extends Error {
  constructor(readonly status: number) { super("Razorpay request failed"); }
}
async function razorpay(auth: Credentials, path: string, body?: object): Promise<unknown> {
  const response = await fetch("https://api.razorpay.com/v1" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Basic " + Buffer.from(auth.keyId + ":" + auth.secret).toString("base64"),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  });
  if (!response.ok) throw new RazorpayError(response.status);
  return response.json();
}

sponsorshipRouter.get("/sponsor-status", sponsorshipLimiter, (_req, res) => {
  const auth = credentials();
  return res.json({ enabled: Boolean(auth), testMode: Boolean(auth?.keyId.startsWith("rzp_test_")) });
});

sponsorshipRouter.post("/create-order", sponsorshipLimiter, async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a whole amount from ₹1 to ₹100,000 in paise (INR)." });
  const auth = credentials();
  if (!auth) return res.status(503).json({ error: "Sponsorship payments are not configured." });
  const { amount, currency } = parsed.data;
  try {
    // Generate receipt on the server: unique, under Razorpay's 40 character limit.
    const receipt = "sp_" + randomUUID().replaceAll("-", "");
    const order = orderSchema.parse(await razorpay(auth, "/orders", { amount, currency, receipt, partial_payment: false, notes: { purpose: "FACHS sponsorship" } }));
    if (order.amount !== amount || order.currency !== currency) throw new Error("Unexpected order");
    return res.status(201).json({
      order_id: order.id, amount: order.amount, currency: order.currency,
      key_id: auth.keyId, order_token: sponsorOrderToken(auth.secret, order.id, order.amount),
    });
  } catch (error) {
    if (error instanceof RazorpayError && (error.status === 401 || error.status === 403)) {
      return res.status(401).json({ error: "Payment provider authentication failed. Please contact FACHS." });
    }
    return res.status(500).json({ error: "Could not create a payment order. Please try again." });
  }
});

sponsorshipRouter.post("/verify-payment", sponsorshipLimiter, async (req, res) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Missing or invalid payment verification fields." });
  const auth = credentials();
  if (!auth) return res.status(503).json({ error: "Sponsorship payments are not configured." });
  const { razorpay_order_id: id, razorpay_payment_id: payId, razorpay_signature: signature, order_token: token, amount } = parsed.data;
  // Authenticate the server-created order before accepting any client-supplied ID.
  if (!matchesDigest(sponsorOrderToken(auth.secret, id, amount), token) ||
      !matchesDigest(digest(auth.secret, id + "|" + payId), signature)) {
    return res.status(400).json({ error: "Payment signature or order verification failed." });
  }
  try {
    const payment = paymentSchema.parse(await razorpay(auth, "/payments/" + encodeURIComponent(payId)));
    if (payment.id !== payId || payment.order_id !== id || payment.amount !== amount || payment.currency !== "INR") {
      return res.status(400).json({ error: "Payment does not match the original order." });
    }
    if (payment.status !== "captured" || payment.amount_refunded !== 0) {
      return res.status(409).json({ error: "Payment is not confirmed as captured. Do not pay again; check the status or contact FACHS.", status: payment.status });
    }
    // Read-only verification is idempotent; no XP, badge or credit is awarded.
    return res.json({ success: true, payment_id: payId, amount, currency: "INR", testMode: auth.keyId.startsWith("rzp_test_") });
  } catch (error) {
    if (error instanceof RazorpayError && (error.status === 401 || error.status === 403)) {
      return res.status(401).json({ error: "Payment provider authentication failed. Do not pay again." });
    }
    return res.status(500).json({ error: "Payment verification is temporarily unavailable. Do not pay again." });
  }
});
