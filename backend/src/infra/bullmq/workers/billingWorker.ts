import type { Job } from "bullmq";
import { createWorker } from "@/infra/bullmq";
import { prisma } from "@/infra/prisma";
import { getRedisClient } from "@/infra/redis";
import { enforceDowngrade } from "@/infra/billing/planEnforcement";
import { enqueueEmail } from "@/infra/email/emailQueue";
import { logger } from "@/shared/utils/logger";
import {
  BILLING_QUEUE_NAME,
  type BillingWebhookJobData,
} from "@/api/v1/billing/billing.service";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** TTL for processed webhook events in Redis (24 hours) */
const EVENT_IDEMPOTENCY_TTL = 24 * 60 * 60;

// ---------------------------------------------------------------------------
// Worker
// ---------------------------------------------------------------------------

/**
 * Start the BullMQ billing worker.
 *
 * Processes Razorpay webhook events asynchronously:
 * - subscription.activated → upgrade company to PAID (STARTER)
 * - subscription.halted → downgrade to FREE, notify admin
 * - subscription.cancelled → downgrade to FREE
 *
 * Each event is idempotent: checked against Redis before processing.
 */
export function startBillingWorker(): void {
  const worker = createWorker<BillingWebhookJobData>(
    BILLING_QUEUE_NAME,
    async (job: Job<BillingWebhookJobData>) => {
      const { eventType, eventId, payload } = job.data;

      logger.info("Processing billing webhook event", {
        jobId: job.id,
        eventType,
        eventId,
      });

      // Idempotency double-check (webhook endpoint also checks)
      const redis = getRedisClient();
      const idempotencyKey = `webhook:razorpay:${eventId}`;
      const existingValue = await redis.get(idempotencyKey);

      if (existingValue === "done") {
        logger.info("Billing event already processed (idempotency check)", {
          eventId,
        });
        return;
      }

      // Extract subscription entity from payload
      const subscriptionEntity = extractSubscriptionFromPayload(payload);
      const razorpaySubId = subscriptionEntity?.id as string | undefined;

      if (!razorpaySubId) {
        logger.warn("No subscription ID found in webhook payload", { eventType });
        await redis.set(idempotencyKey, "done", "EX", EVENT_IDEMPOTENCY_TTL);
        return;
      }

      // Find company by razorpaySubId
      const subscription = await prisma.subscription.findFirst({
        where: { razorpaySubId },
        include: {
          company: {
            select: { id: true, name: true },
          },
        },
      });

      if (!subscription) {
        logger.warn("No subscription found for Razorpay sub ID", { razorpaySubId });
        await redis.set(idempotencyKey, "done", "EX", EVENT_IDEMPOTENCY_TTL);
        return;
      }

      const companyId = subscription.companyId;

      // Handle event
      switch (eventType) {
        case "subscription.activated":
          await handleActivated(companyId, razorpaySubId);
          break;

        case "subscription.halted":
          await handleHalted(companyId, subscription.company.name);
          break;

        case "subscription.cancelled":
          await handleCancelled(companyId);
          break;

        default:
          logger.info("Unhandled billing event type, skipping", { eventType });
      }

      // Mark as fully processed
      await redis.set(idempotencyKey, "done", "EX", EVENT_IDEMPOTENCY_TTL);

      logger.info("Billing event processed successfully", {
        eventType,
        companyId,
        eventId,
      });
    },
    2, // concurrency
  );

  worker.on("error", (err) => {
    logger.error("Billing worker error", { error: err.message });
  });

  logger.info("✅ Billing worker started");
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

/**
 * subscription.activated → set company.plan = STARTER (PAID)
 */
async function handleActivated(companyId: string, razorpaySubId: string): Promise<void> {
  await prisma.subscription.update({
    where: { companyId },
    data: {
      plan: "STARTER",
      status: "ACTIVE",
      razorpaySubId,
      currentPeriodStart: new Date(),
    },
  });

  logger.info("Company upgraded to STARTER (PAID)", { companyId });
}

/**
 * subscription.halted → set company.plan = FREE, notify admin
 */
async function handleHalted(companyId: string, companyName: string): Promise<void> {
  await prisma.subscription.update({
    where: { companyId },
    data: {
      plan: "FREE",
      status: "PAST_DUE",
    },
  });

  // Enforce downgrade limits
  await enforceDowngrade(companyId);

  // Notify admins
  const admins = await prisma.user.findMany({
    where: {
      companyId,
      role: { in: ["ADMIN", "SUPER_ADMIN"] },
      isActive: true,
    },
    select: { email: true, firstName: true },
  });

  const appName = process.env["APP_NAME"] ?? "FormFlow";

  for (const admin of admins) {
    await enqueueEmail({
      to: admin.email,
      subject: `${appName} — Payment failed: subscription halted`,
      html: `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;">
    <tr><td align="center" style="padding:40px 20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px rgba(0,0,0,0.07);">
        <tr><td style="background:linear-gradient(135deg,#dc2626 0%,#b91c1c 100%);padding:32px 40px;text-align:center;">
          <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;">Subscription Halted</h1>
        </td></tr>
        <tr><td style="padding:40px;color:#374151;font-size:16px;line-height:1.6;">
          <p>Hi ${admin.firstName},</p>
          <p>The subscription for <strong>${companyName}</strong> has been halted due to payment failure.</p>
          <p>Your plan has been downgraded to <strong>FREE</strong>. Some features and forms may have been restricted.</p>
          <p>Please update your payment method to resume your subscription.</p>
        </td></tr>
        <tr><td style="background-color:#f9fafb;padding:20px 40px;border-top:1px solid #e5e7eb;">
          <p style="margin:0;color:#9ca3af;font-size:12px;text-align:center;">This is an automated notification from ${appName}.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
      text: `Hi ${admin.firstName},\n\nThe subscription for ${companyName} has been halted due to payment failure. Your plan has been downgraded to FREE.\n\nPlease update your payment method to resume your subscription.\n\n— ${appName}`,
    });
  }

  logger.warn("Company downgraded due to halted subscription", { companyId });
}

/**
 * subscription.cancelled → set company.plan = FREE
 */
async function handleCancelled(companyId: string): Promise<void> {
  await prisma.subscription.update({
    where: { companyId },
    data: {
      plan: "FREE",
      status: "CANCELLED",
    },
  });

  // Enforce downgrade limits
  await enforceDowngrade(companyId);

  logger.info("Company downgraded due to cancelled subscription", { companyId });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractSubscriptionFromPayload(
  payload: Record<string, unknown>,
): Record<string, unknown> | undefined {
  // Razorpay webhook structure: { payload: { subscription: { entity: {...} } } }
  const inner = payload["payload"] as Record<string, unknown> | undefined;
  if (!inner) return undefined;

  const sub = inner["subscription"] as Record<string, unknown> | undefined;
  if (!sub) return undefined;

  return (sub["entity"] as Record<string, unknown>) ?? undefined;
}
