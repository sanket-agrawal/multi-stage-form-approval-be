import { prisma } from "@/infra/prisma";
import { getRazorpayClient, verifyWebhookSignature } from "@/infra/razorpay";
import { getRedisClient } from "@/infra/redis";
import { getQueue } from "@/infra/bullmq";
import { logger } from "@/shared/utils/logger";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@/shared/middlewares/AppError";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const BILLING_QUEUE_NAME = "billing";

/** TTL for processed webhook events in Redis (24 hours) */
const EVENT_IDEMPOTENCY_TTL = 24 * 60 * 60;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CheckoutResult {
  subscriptionId: string;
  checkoutUrl: string;
}

export interface BillingWebhookJobData {
  eventType: string;
  eventId: string;
  payload: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Service: Create Checkout (Razorpay Subscription)
// ---------------------------------------------------------------------------

/**
 * Create a Razorpay subscription for a company's PAID plan.
 *
 * - Validates the company exists and isn't already subscribed
 * - Creates a Razorpay subscription via the SDK
 * - Stores the subscriptionId on the Subscription record
 * - Returns the subscription ID and checkout URL
 */
export async function createCheckout(
  companyId: string,
  planIdOverride?: string,
): Promise<CheckoutResult> {
  // 1. Fetch company + subscription
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    include: {
      subscription: true,
    },
  });

  if (!company) {
    throw new NotFoundError("Company not found");
  }

  // 2. Check if already on a paid plan
  if (
    company.subscription &&
    company.subscription.plan !== "FREE" &&
    company.subscription.status === "ACTIVE"
  ) {
    throw new ConflictError(
      `Company is already on the ${company.subscription.plan} plan`,
    );
  }

  // 3. Determine plan ID
  const planId = planIdOverride ?? process.env["RAZORPAY_PLAN_ID"];
  if (!planId) {
    throw new BadRequestError(
      "Razorpay plan ID not configured. Set RAZORPAY_PLAN_ID or provide planId.",
    );
  }

  // 4. Create Razorpay subscription
  const razorpay = getRazorpayClient();

  let razorpaySubscription: { id: string; short_url?: string };

  try {
    razorpaySubscription = await razorpay.subscriptions.create({
      plan_id: planId,
      total_count: 12, // 12 billing cycles (1 year for monthly)
      quantity: 1,
      notes: {
        companyId,
        companyName: company.name,
      },
    });
  } catch (error) {
    logger.error("Failed to create Razorpay subscription", {
      companyId,
      planId,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new BadRequestError(
      "Failed to create subscription. Please try again.",
    );
  }

  // 5. Upsert subscription record in DB
  await prisma.subscription.upsert({
    where: { companyId },
    update: {
      razorpaySubId: razorpaySubscription.id,
      status: "ACTIVE",
    },
    create: {
      companyId,
      plan: "FREE", // Will be upgraded when subscription.activated webhook fires
      status: "ACTIVE",
      razorpaySubId: razorpaySubscription.id,
    },
  });

  logger.info("Razorpay subscription created", {
    companyId,
    subscriptionId: razorpaySubscription.id,
  });

  return {
    subscriptionId: razorpaySubscription.id,
    checkoutUrl: razorpaySubscription.short_url ?? "",
  };
}

// ---------------------------------------------------------------------------
// Service: Process Webhook
// ---------------------------------------------------------------------------

/**
 * Validate and dispatch a Razorpay webhook event.
 *
 * - Verifies HMAC signature
 * - Checks Redis for idempotency (prevents double-processing)
 * - Queues the event for async processing via BullMQ
 * - Returns 200 immediately
 */
export async function processWebhook(
  rawBody: string,
  signature: string,
  parsedBody: Record<string, unknown>,
): Promise<void> {
  // 1. Verify signature
  if (!verifyWebhookSignature(rawBody, signature)) {
    throw new BadRequestError("Invalid webhook signature");
  }

  // 2. Extract event info
  const eventType = parsedBody["event"] as string | undefined;
  const eventId =
    (parsedBody["account_id"] as string ?? "") +
    ":" +
    (parsedBody["event"] as string ?? "") +
    ":" +
    String(parsedBody["created_at"] ?? Date.now());

  if (!eventType) {
    throw new BadRequestError("Missing event type in webhook payload");
  }

  // 3. Idempotency check via Redis
  const redis = getRedisClient();
  const idempotencyKey = `webhook:razorpay:${eventId}`;
  const alreadyProcessed = await redis.get(idempotencyKey);

  if (alreadyProcessed) {
    logger.info("Duplicate webhook event — already processed", { eventId, eventType });
    return;
  }

  // 4. Mark as processing in Redis (24h TTL)
  await redis.set(idempotencyKey, "processing", "EX", EVENT_IDEMPOTENCY_TTL);

  // 5. Queue for async processing
  const billingQueue = getQueue(BILLING_QUEUE_NAME);
  await billingQueue.add(
    `billing:${eventType}`,
    {
      eventType,
      eventId,
      payload: parsedBody,
    } satisfies BillingWebhookJobData,
    {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
    },
  );

  logger.info("Webhook event queued for processing", { eventType, eventId });
}
