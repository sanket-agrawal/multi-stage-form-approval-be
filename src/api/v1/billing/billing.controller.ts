import type { Request, Response } from "express";
import { successResponse, errorResponse } from "@/shared/utils/apiResponse";
import * as billingService from "./billing.service";
import type { CheckoutInput } from "./billing.schema";

// ---------------------------------------------------------------------------
// POST /api/v1/billing/checkout
// ---------------------------------------------------------------------------

/**
 * Create a Razorpay subscription checkout.
 *
 * Protected: ADMIN / SUPER_ADMIN only.
 * Returns subscriptionId and checkoutUrl for the client.
 */
export async function createCheckout(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;
  const input = req.body as CheckoutInput;

  const result = await billingService.createCheckout(companyId, input.planId);

  successResponse(res, result, "Checkout session created", 201);
}

// ---------------------------------------------------------------------------
// POST /api/v1/billing/webhook
// ---------------------------------------------------------------------------

/**
 * Handle Razorpay webhook events.
 *
 * Public endpoint — no authentication required.
 * Validates webhook signature via HMAC.
 * Returns 200 immediately; actual processing happens async via BullMQ.
 */
export async function handleWebhook(req: Request, res: Response): Promise<void> {
  const signature = req.headers["x-razorpay-signature"] as string | undefined;

  if (!signature) {
    errorResponse(res, "Missing x-razorpay-signature header", 400);
    return;
  }

  // Use raw body for signature verification
  const rawBody = req.rawBody?.toString("utf-8") ?? JSON.stringify(req.body);

  await billingService.processWebhook(rawBody, signature, req.body);

  // Return 200 immediately as required by Razorpay
  successResponse(res, null, "Webhook received");
}
