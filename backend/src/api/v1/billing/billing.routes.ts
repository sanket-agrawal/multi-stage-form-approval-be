import { Router } from "express";
import { asyncHandler } from "@/shared/utils/asyncHandler";
import { authenticate } from "@/shared/middlewares/authenticate";
import { authorize } from "@/shared/middlewares/authorize";
import { validateRequest } from "@/shared/middlewares/validateRequest";
import { checkoutSchema } from "./billing.schema";
import * as billingController from "./billing.controller";

const router = Router();

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * POST /api/v1/billing/checkout
 * Protected — ADMIN / SUPER_ADMIN only
 * Create a Razorpay subscription for the PAID plan.
 */
router.post(
  "/checkout",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateRequest(checkoutSchema),
  asyncHandler(billingController.createCheckout),
);

/**
 * POST /api/v1/billing/webhook
 * Public — no authentication required
 * Handles incoming Razorpay webhook events.
 * Signature verification is done in the service layer.
 */
router.post(
  "/webhook",
  asyncHandler(billingController.handleWebhook),
);

export default router;
