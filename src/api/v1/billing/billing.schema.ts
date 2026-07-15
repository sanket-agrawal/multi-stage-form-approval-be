import { z } from "zod";

// ---------------------------------------------------------------------------
// POST /api/v1/billing/checkout — Create subscription
// ---------------------------------------------------------------------------

export const checkoutSchema = z
  .object({
    /** Optional: Razorpay plan to subscribe to. Defaults to env RAZORPAY_PLAN_ID. */
    planId: z.string().min(1).optional(),
  })
  .strict();

export type CheckoutInput = z.infer<typeof checkoutSchema>;
