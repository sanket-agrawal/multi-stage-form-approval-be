import { getQueue } from "@/infra/bullmq";
import { logger } from "@/shared/utils/logger";
import type { Queue } from "bullmq";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type NotificationType =
  | "STAGE_PENDING"
  | "STAGE_APPROVED"
  | "STAGE_REJECTED"
  | "SUBMISSION_COMPLETED"
  | "SUBMISSION_CANCELLED"
  | "REMINDER"
  | "STALLED";

export interface NotificationJobData {
  type: NotificationType;
  submissionId: string;
  recipientId: string;
  meta: {
    formTitle: string;
    stageName?: string;
    stageOrder?: number;
    submitterName?: string;
    approverName?: string;
    comment?: string;
    companyId: string;
  };
}

// ---------------------------------------------------------------------------
// Queue name constant
// ---------------------------------------------------------------------------
export const NOTIFICATION_QUEUE_NAME = "notifications";

// ---------------------------------------------------------------------------
// Lazy-initialized notification queue
// ---------------------------------------------------------------------------
let notificationQueue: Queue<NotificationJobData> | null = null;

function getNotificationQueue(): Queue<NotificationJobData> {
  if (!notificationQueue) {
    notificationQueue = getQueue(NOTIFICATION_QUEUE_NAME) as Queue<NotificationJobData>;
  }
  return notificationQueue;
}

// ---------------------------------------------------------------------------
// Enqueue a notification job
// ---------------------------------------------------------------------------

/**
 * Add a notification job to the BullMQ queue.
 *
 * Uses 3 retries with exponential backoff. Dead letter
 * logging is handled by the worker on final failure.
 */
export async function enqueueNotification(data: NotificationJobData): Promise<void> {
  const queue = getNotificationQueue();

  await queue.add(`notification:${data.type}`, data, {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 1000,
    },
  });

  logger.info("Notification job enqueued", {
    type: data.type,
    submissionId: data.submissionId,
    recipientId: data.recipientId,
  });
}
