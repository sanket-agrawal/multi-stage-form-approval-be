import { createWorker, getQueue } from "@/infra/bullmq";
import { prisma } from "@/infra/prisma";
import { enqueueNotification } from "@/infra/notifications/notificationQueue";
import { logger } from "@/shared/utils/logger";
import type { Job } from "bullmq";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const REMINDER_QUEUE_NAME = "reminders";

/** How long a stage must be pending before a reminder is sent (24 hours) */
const STALE_THRESHOLD_MS = 24 * 60 * 60 * 1000;

/** Maximum reminders per approval before marking as STALLED */
const MAX_REMINDERS = 3;

// ---------------------------------------------------------------------------
// Job data type (repeatable — no payload needed)
// ---------------------------------------------------------------------------

interface ReminderJobData {
  triggeredAt: string;
}

// ---------------------------------------------------------------------------
// Worker
// ---------------------------------------------------------------------------

/**
 * Start the BullMQ reminder worker.
 *
 * This worker runs on a repeatable schedule (every 1 hour) and:
 * 1. Finds all Approval rows where status=PENDING and updatedAt < now - 24h
 * 2. For each: re-queues a REMINDER notification job to the approver
 * 3. Increments reminderCount on the Approval
 * 4. After MAX_REMINDERS (3): marks the Submission as STALLED and notifies COMPANY_ADMIN
 */
export function startReminderWorker(): void {
  // Create the repeatable job (every 1 hour)
  const reminderQueue = getQueue(REMINDER_QUEUE_NAME);

  // Add repeatable job if not already present
  reminderQueue
    .add(
      "check-stale-approvals",
      { triggeredAt: new Date().toISOString() },
      {
        repeat: {
          pattern: "0 * * * *", // Every hour on the hour
        },
        removeOnComplete: { count: 24 }, // Keep last 24 runs
        removeOnFail: { count: 100 },
      },
    )
    .catch((err) => {
      logger.error("Failed to register repeatable reminder job", {
        error: err instanceof Error ? err.message : String(err),
      });
    });

  // Create the worker to process the job
  const worker = createWorker<ReminderJobData>(
    REMINDER_QUEUE_NAME,
    async (_job: Job<ReminderJobData>) => {
      logger.info("⏰ Reminder worker running — checking stale approvals");

      const staleThreshold = new Date(Date.now() - STALE_THRESHOLD_MS);

      // Find all PENDING approvals that haven't been updated in 24+ hours
      // and haven't exceeded the reminder cap
      const staleApprovals = await prisma.approval.findMany({
        where: {
          status: "PENDING",
          updatedAt: { lt: staleThreshold },
          reminderCount: { lt: MAX_REMINDERS },
        },
        include: {
          submission: {
            select: {
              id: true,
              status: true,
              companyId: true,
              form: { select: { title: true } },
            },
          },
        },
      });

      logger.info(`Found ${staleApprovals.length} stale approval(s) to remind`);

      for (const approval of staleApprovals) {
        // Skip if submission is no longer active
        if (
          approval.submission.status !== "IN_REVIEW" &&
          approval.submission.status !== "PENDING"
        ) {
          continue;
        }

        try {
          // Increment reminder count
          await prisma.approval.update({
            where: { id: approval.id },
            data: { reminderCount: { increment: 1 } },
          });

          // Queue reminder notification to the approver
          await enqueueNotification({
            type: "REMINDER",
            submissionId: approval.submissionId,
            recipientId: approval.approverId,
            meta: {
              formTitle: approval.submission.form.title,
              stageName: approval.stageName,
              stageOrder: approval.stageOrder,
              companyId: approval.submission.companyId,
            },
          });

          logger.info("Reminder queued for stale approval", {
            approvalId: approval.id,
            submissionId: approval.submissionId,
            approverId: approval.approverId,
            reminderCount: approval.reminderCount + 1,
          });
        } catch (error) {
          logger.error("Failed to process reminder for approval", {
            approvalId: approval.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      // Now check for approvals that have exceeded the reminder cap
      await handleStalledApprovals();
    },
    1, // concurrency: 1 (only one reminder check at a time)
  );

  worker.on("error", (err) => {
    logger.error("Reminder worker error", { error: err.message });
  });

  logger.info("✅ Reminder worker started (repeatable: every 1 hour)");
}

// ---------------------------------------------------------------------------
// Handle STALLED submissions
// ---------------------------------------------------------------------------

/**
 * Find approvals that have reached MAX_REMINDERS and flag their
 * submissions as STALLED. Notify the company admin.
 */
async function handleStalledApprovals(): Promise<void> {
  const stalledApprovals = await prisma.approval.findMany({
    where: {
      status: "PENDING",
      reminderCount: { gte: MAX_REMINDERS },
      submission: {
        status: { in: ["IN_REVIEW", "PENDING"] },
      },
    },
    include: {
      submission: {
        select: {
          id: true,
          companyId: true,
          form: { select: { title: true } },
        },
      },
    },
  });

  for (const approval of stalledApprovals) {
    try {
      // Mark submission as STALLED
      await prisma.submission.update({
        where: { id: approval.submissionId },
        data: { status: "STALLED" },
      });

      // Audit log
      await prisma.approvalLog.create({
        data: {
          submissionId: approval.submissionId,
          actorId: approval.approverId,
          action: "SKIPPED",
          stageOrder: approval.stageOrder,
          comment: `Submission stalled: ${MAX_REMINDERS} reminders sent without action at stage "${approval.stageName}"`,
        },
      });

      // Find COMPANY_ADMIN(s) to notify
      const admins = await prisma.user.findMany({
        where: {
          companyId: approval.submission.companyId,
          role: { in: ["ADMIN", "SUPER_ADMIN"] },
          isActive: true,
        },
        select: { id: true },
      });

      for (const admin of admins) {
        await enqueueNotification({
          type: "STALLED",
          submissionId: approval.submissionId,
          recipientId: admin.id,
          meta: {
            formTitle: approval.submission.form.title,
            stageName: approval.stageName,
            stageOrder: approval.stageOrder,
            companyId: approval.submission.companyId,
          },
        });
      }

      logger.warn("Submission marked as STALLED", {
        submissionId: approval.submissionId,
        approvalId: approval.id,
        stageName: approval.stageName,
        reminderCount: approval.reminderCount,
      });
    } catch (error) {
      logger.error("Failed to handle stalled approval", {
        approvalId: approval.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
