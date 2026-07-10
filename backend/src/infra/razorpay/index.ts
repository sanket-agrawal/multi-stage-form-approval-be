import Razorpay from "razorpay";
import crypto from "crypto";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Razorpay client singleton
// ---------------------------------------------------------------------------
let razorpayInstance: Razorpay | null = null;

export function getRazorpayClient(): Razorpay {
  if (razorpayInstance) {
    return razorpayInstance;
  }

  const keyId = process.env["RAZORPAY_KEY_ID"];
  const keySecret = process.env["RAZORPAY_KEY_SECRET"];

  if (!keyId || !keySecret) {
    logger.warn("Razorpay not configured — RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET missing");
  }

  razorpayInstance = new Razorpay({
    key_id: keyId ?? "",
    key_secret: keySecret ?? "",
  });

  logger.info("✅ Razorpay client initialized");
  return razorpayInstance;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export interface CreateOrderOptions {
  amount: number; // in paise (INR smallest unit)
  currency?: string;
  receipt: string;
  notes?: Record<string, string>;
}

/**
 * Create a Razorpay order.
 */
export async function createOrder(options: CreateOrderOptions) {
  const client = getRazorpayClient();

  const order = await client.orders.create({
    amount: options.amount,
    currency: options.currency ?? "INR",
    receipt: options.receipt,
    notes: options.notes ?? {},
  });

  logger.info("Razorpay order created", { orderId: order.id, amount: options.amount });
  return order;
}

/**
 * Verify a Razorpay payment signature.
 */
export function verifyPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}): boolean {
  const webhookSecret = process.env["RAZORPAY_KEY_SECRET"];

  if (!webhookSecret) {
    logger.error("Cannot verify payment — RAZORPAY_KEY_SECRET not set");
    return false;
  }

  const body = `${params.orderId}|${params.paymentId}`;
  const expectedSignature = crypto
    .createHmac("sha256", webhookSecret)
    .update(body)
    .digest("hex");

  const isValid = expectedSignature === params.signature;

  if (!isValid) {
    logger.warn("Invalid Razorpay payment signature", {
      orderId: params.orderId,
      paymentId: params.paymentId,
    });
  }

  return isValid;
}

/**
 * Verify a Razorpay webhook signature.
 */
export function verifyWebhookSignature(body: string, signature: string): boolean {
  const webhookSecret = process.env["RAZORPAY_WEBHOOK_SECRET"];

  if (!webhookSecret) {
    logger.error("Cannot verify webhook — RAZORPAY_WEBHOOK_SECRET not set");
    return false;
  }

  const expectedSignature = crypto
    .createHmac("sha256", webhookSecret)
    .update(body)
    .digest("hex");

  return crypto.timingSafeEqual(
    Buffer.from(expectedSignature, "hex"),
    Buffer.from(signature, "hex"),
  );
}
