import type { Job } from "bullmq";
import { createWorker } from "@/infra/bullmq";
import { sendResendMail } from "@/infra/email/resend";
import { getTemplateForType } from "@/infra/email/templates";
import { prisma } from "@/infra/prisma";
import {
  NOTIFICATION_QUEUE_NAME,
  type NotificationJobData,
} from "./notificationQueue";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_FROM = "notifications@yourapp.com";

/** Plans that qualify for custom email domain */
const PAID_PLANS = new Set(["STARTER", "PROFESSIONAL", "ENTERPRISE"]);

// ---------------------------------------------------------------------------
// Worker
// ---------------------------------------------------------------------------

/**
 * Start the BullMQ notification worker.
 *
 * Processes notification jobs by:
 * 1. Looking up the recipient's email and company info from the database
 * 2. Determining the correct "from" address (custom domain if available)
 * 3. Generating contextual email content via template files
 * 4. Sending email via Resend SDK
 * 5. Logging every send attempt to NotificationLog table
 *
 * On final failure (all retries exhausted), logs to DeadLetterLog table.
 */
export function startNotificationWorker(): void {
  const worker = createWorker<NotificationJobData>(
    NOTIFICATION_QUEUE_NAME,
    async (job: Job<NotificationJobData>) => {
      logger.debug("Processing notification job", {
        jobId: job.id,
        type: job.data.type,
        submissionId: job.data.submissionId,
        recipientId: job.data.recipientId,
        attempt: job.attemptsMade + 1,
      });

      // 1. Look up recipient
      const recipient = await prisma.user.findUnique({
        where: { id: job.data.recipientId },
        select: { email: true, firstName: true, lastName: true, isActive: true },
      });

      if (!recipient || !recipient.isActive) {
        logger.warn("Notification recipient not found or inactive, skipping", {
          recipientId: job.data.recipientId,
          submissionId: job.data.submissionId,
        });
        return; // Don't retry — recipient doesn't exist
      }

      // 2. Resolve "from" address based on company plan + custom domain
      const fromAddress = await resolveFromAddress(job.data.meta.companyId);

      // 3. Build email content using template files
      const frontendUrl = process.env["FRONTEND_URL"] ?? "http://localhost:3000";
      const emailContent = getTemplateForType(job.data.type, {
        formTitle: job.data.meta.formTitle ?? "Unknown Form",
        stageName: job.data.meta.stageName,
        submitterName: job.data.meta.submitterName,
        approverName: job.data.meta.approverName,
        comment: job.data.meta.comment,
        submissionId: job.data.submissionId,
        frontendUrl,
      });

      // 4. Send via Resend
      try {
        await sendResendMail({
          to: recipient.email,
          subject: emailContent.subject,
          html: emailContent.html,
          text: emailContent.text,
          from: fromAddress,
        });

        // 5. Log successful send
        await logNotification({
          type: job.data.type,
          submissionId: job.data.submissionId,
          recipientId: job.data.recipientId,
          recipientEmail: recipient.email,
          status: "SENT",
          sentFrom: fromAddress,
        });

        logger.info("Notification processed → email sent", {
          type: job.data.type,
          recipientEmail: recipient.email,
          submissionId: job.data.submissionId,
          from: fromAddress,
        });
      } catch (sendError) {
        // Log failed attempt
        await logNotification({
          type: job.data.type,
          submissionId: job.data.submissionId,
          recipientId: job.data.recipientId,
          recipientEmail: recipient.email,
          status: "FAILED",
          error: sendError instanceof Error ? sendError.message : String(sendError),
          sentFrom: fromAddress,
        });

        throw sendError; // Re-throw so BullMQ retries
      }
    },
    3, // concurrency
  );

  // Dead-letter logging: when all retries are exhausted
  worker.on("failed", (job, err) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 3)) {
      logger.error("📭 Notification job moved to dead letter", {
        jobId: job.id,
        type: job.data.type,
        submissionId: job.data.submissionId,
        recipientId: job.data.recipientId,
        error: err.message,
        attempts: job.attemptsMade,
      });

      // Log to DeadLetterLog table (best-effort)
      prisma.deadLetterLog
        .create({
          data: {
            queue: NOTIFICATION_QUEUE_NAME,
            jobId: job.id ?? null,
            jobName: job.name,
            payload: JSON.parse(JSON.stringify(job.data)),
            error: err.message,
            attempts: job.attemptsMade,
          },
        })
        .catch((dbErr) => {
          logger.error("Failed to log dead letter to DB", {
            error: dbErr instanceof Error ? dbErr.message : String(dbErr),
          });
        });
    }
  });

  logger.info("✅ Notification worker started");
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Determine the "from" email address based on company plan and custom domain.
 *
 * If the company is on a paid plan and has a custom email domain configured,
 * emails are sent from `approvals@{customDomain}`. Otherwise, the default
 * application address is used.
 */
async function resolveFromAddress(companyId: string): Promise<string> {
  try {
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: {
        customEmailDomain: true,
        subscription: {
          select: { plan: true, status: true },
        },
      },
    });

    if (
      company?.customEmailDomain &&
      company.subscription?.status === "ACTIVE" &&
      PAID_PLANS.has(company.subscription.plan)
    ) {
      return `approvals@${company.customEmailDomain}`;
    }
  } catch (error) {
    logger.warn("Failed to resolve custom email domain, using default", {
      companyId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return DEFAULT_FROM;
}

/**
 * Log a notification send attempt to the NotificationLog table.
 */
async function logNotification(data: {
  type: string;
  submissionId: string;
  recipientId: string;
  recipientEmail: string;
  status: string;
  error?: string;
  sentFrom?: string;
}): Promise<void> {
  try {
    await prisma.notificationLog.create({
      data: {
        type: data.type,
        submissionId: data.submissionId,
        recipientId: data.recipientId,
        recipientEmail: data.recipientEmail,
        status: data.status,
        error: data.error ?? null,
        sentFrom: data.sentFrom ?? null,
      },
    });
  } catch (error) {
    // Best-effort logging — don't fail the job
    logger.error("Failed to log notification to DB", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
