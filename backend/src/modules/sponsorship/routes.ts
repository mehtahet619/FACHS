import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const sponsorshipRouter = Router();
const limiter = rateLimit({ windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false });
const amountSchema = z.number().int().min(100).max(10_000_000);
const transactionSchema = z.string().regex(/^sp[a-f0-9]{20}$/);
const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
const safeField = (value: string) => !value.includes("|") && !/[\r\n]/.test(value);
const createSchema = z.object({
  amount: amountSchema,
  firstname: z.string().trim().min(1).max(60).refine(safeField),
  email: z.string().trim().email().max(120).refine(safeField),
  phone: z.string().regex(/^[0-9]{10}$/),
});
const verifySchema = z.object({ txnid: transactionSchema, amount: amountSchema, token: tokenSchema });
const resultSchema = z.object({
  status: z.union([z.number(), z.string()]),
  transaction_details: z.record(z.object({
    txnid: z.string(),
    mihpayid: z.union([z.string(), z.number()]).optional(),
    amt: z.union([z.string(), z.number()]).optional(),
    status: z.string().optional(),
    unmappedstatus: z.string().optional(),
  })),
});

function credentials() {
  const key = process.env.PAYU_MERCHANT_KEY?.trim();
  const salt = process.env.PAYU_MERCHANT_SALT?.trim();
  const mode = process.env.PAYU_MODE;
  if (!key || !salt || (mode !== "test" && mode !== "live")) return null;
  return { key, salt, mode, enabled: mode === "test" || process.env.PAYU_SUPPORT_APPROVED === "true" };
}
type Credentials = NonNullable<ReturnType<typeof credentials>>;
const frontend = "https://fachs.fit";
const backend = "https://adaptive-fit-api.onrender.com";
const productinfo = "FACHS voluntary community support";

export function sha512(value: string): string {
  return createHash("sha512").update(value).digest("hex");
}
export function paymentHash(fields: { key: string; txnid: string; amount: string; productinfo: string; firstname: string; email: string }, salt: string): string {
  return sha512([fields.key, fields.txnid, fields.amount, fields.productinfo, fields.firstname, fields.email, ...Array<string>(10).fill(""), salt].join("|"));
}
export function orderToken(salt: string, txnid: string, amount: number, mode: string): string {
  return createHmac("sha256", salt).update(["fachs-payu-v1", mode, txnid, amount].join("|")).digest("hex");
}
export function equalToken(expected: string, actual: string): boolean {
  if (!tokenSchema.safeParse(expected).success || !tokenSchema.safeParse(actual).success) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex"));
}
export function capturedPayment(data: { status?: string; unmappedstatus?: string; txnid: string; amt?: string | number }, txnid: string, amount: number): boolean {
  return data.txnid === txnid && data.amt !== undefined && Number(data.amt) === amount / 100 &&
    data.status === "success" && data.unmappedstatus === "captured";
}

sponsorshipRouter.get("/sponsor-status", limiter, (_req, res) => {
  const auth = credentials();
  return res.json({ provider: "payu", enabled: Boolean(auth?.enabled), testMode: auth?.mode === "test" });
});

sponsorshipRouter.post("/payu/start", limiter, (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid amount, name, email and 10-digit mobile number." });
  const auth = credentials();
  if (!auth?.enabled) return res.status(503).json({ error: "PayU checkout is not available yet." });
  const { amount, firstname, email, phone } = parsed.data;
  const txnid = "sp" + randomBytes(10).toString("hex");
  const callback = backend + "/api/payu/return";
  const fields = {
    key: auth.key, txnid, amount: (amount / 100).toFixed(2), productinfo, firstname, email, phone,
    surl: callback, furl: callback, curl: callback,
  };
  return res.status(201).json({
    action: auth.mode === "live" ? "https://secure.payu.in/_payment" : "https://test.payu.in/_payment",
    fields: { ...fields, hash: paymentHash(fields, auth.salt) },
    pending: { txnid, amount, token: orderToken(auth.salt, txnid, amount, auth.mode) },
  });
});

// PayU returns a browser POST. The callback is deliberately not a payment
// decision: no callback fields are trusted or reflected. Only the Verify
// Payment API below may confirm a transaction, using the browser's signed
// order reference. No personal or payment data is put in redirect URLs.
sponsorshipRouter.post("/payu/return", limiter, express.urlencoded({ extended: false, limit: "32kb" }), (_req, res) => {
  return res.redirect(303, frontend + "/sponsor?payu_return=1");
});
sponsorshipRouter.get("/payu/return", limiter, (_req, res) => res.redirect(303, frontend + "/sponsor?payu_return=1"));

async function verifyWithPayU(auth: Credentials, txnid: string) {
  const endpoint = auth.mode === "live"
    ? "https://info.payu.in/merchant/postservice.php?form=2"
    : "https://test.payu.in/merchant/postservice.php?form=2";
  const command = "verify_payment";
  const body = new URLSearchParams({ key: auth.key, command, var1: txnid, hash: sha512([auth.key, command, txnid, auth.salt].join("|")) });
  const response = await fetch(endpoint, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body, redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("PayU verification unavailable");
  return resultSchema.parse(await response.json());
}

sponsorshipRouter.post("/payu/verify", limiter, async (req, res) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid payment reference." });
  const auth = credentials();
  if (!auth) return res.status(503).json({ error: "Payment verification is temporarily unavailable." });
  const { txnid, amount, token } = parsed.data;
  if (!equalToken(orderToken(auth.salt, txnid, amount, auth.mode), token)) {
    return res.status(400).json({ error: "Payment reference verification failed. Contact FACHS before paying again." });
  }
  try {
    const result = await verifyWithPayU(auth, txnid);
    // eslint-disable-next-line security/detect-object-injection -- validated server-issued transaction ID
    const payment = result.transaction_details[txnid];
    if (String(result.status) === "1" && payment && capturedPayment(payment, txnid, amount) && payment.mihpayid) {
      return res.json({ success: true, payment_id: String(payment.mihpayid), amount, testMode: auth.mode === "test" });
    }
    if (payment?.txnid === txnid && payment.amt !== undefined && Number(payment.amt) === amount / 100 &&
        payment.status === "failure" && ["failed", "usercancelled", "bounced"].includes(payment.unmappedstatus || "")) {
      return res.json({ success: false, failed: true });
    }
    return res.status(409).json({ error: "Payment is not confirmed. Check again before paying." });
  } catch {
    return res.status(503).json({ error: "PayU verification is temporarily unavailable. Do not pay again." });
  }
});
