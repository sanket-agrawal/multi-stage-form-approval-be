import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { getQueue } from "@/infra/bullmq";
import { NOTIFICATION_QUEUE_NAME } from "@/infra/notifications/notificationQueue";
import { EMAIL_QUEUE_NAME } from "@/infra/email/emailQueue";
import { REMINDER_QUEUE_NAME } from "@/infra/bullmq/workers/reminderWorker";
import { BILLING_QUEUE_NAME } from "@/api/v1/billing/billing.service";
import { logger } from "@/shared/utils/logger";
import type { Express } from "express";
import { authenticate } from "@/shared/middlewares/authenticate";
import { authorize } from "@/shared/middlewares/authorize";

// ---------------------------------------------------------------------------
// Bull Board Setup
// ---------------------------------------------------------------------------

/**
 * Mount the Bull Board UI at `/admin/queues`.
 *
 * Protected by `authenticate` + `authorize(SUPER_ADMIN)` middleware,
 * ensuring only super admins can view queue dashboards.
 *
 * Shows all application queues:
 * - notifications
 * - email
 * - reminders
 */
export function mountBullBoard(app: Express): void {
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath("/admin/queues");

  createBullBoard({
    queues: [
      new BullMQAdapter(getQueue(NOTIFICATION_QUEUE_NAME)),
      new BullMQAdapter(getQueue(EMAIL_QUEUE_NAME)),
      new BullMQAdapter(getQueue(REMINDER_QUEUE_NAME)),
      new BullMQAdapter(getQueue(BILLING_QUEUE_NAME)),
    ],
    serverAdapter,
  });

  // Protect the Bull Board UI with auth middleware
  app.use(
    "/admin/queues",
    authenticate,
    authorize("SUPER_ADMIN"),
    serverAdapter.getRouter(),
  );

  logger.info("✅ Bull Board mounted at /admin/queues");
}
