import { getQueue } from "@/infra/bullmq";
import { logger } from "@/shared/utils/logger";
import type { Queue } from "bullmq";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface EmailJobData {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
}

// ---------------------------------------------------------------------------
// Queue name constant
// ---------------------------------------------------------------------------
export const EMAIL_QUEUE_NAME = "email";

// ---------------------------------------------------------------------------
// Lazy-initialized email queue
// ---------------------------------------------------------------------------
let emailQueue: Queue<EmailJobData> | null = null;

function getEmailQueue(): Queue<EmailJobData> {
  if (!emailQueue) {
    emailQueue = getQueue(EMAIL_QUEUE_NAME) as Queue<EmailJobData>;
  }
  return emailQueue;
}

// ---------------------------------------------------------------------------
// Enqueue an email job
// ---------------------------------------------------------------------------

/**
 * Add an email job to the BullMQ queue.
 *
 * Default job options (3 attempts, exponential backoff) are inherited
 * from the queue's `defaultJobOptions` configured in `@/infra/bullmq`.
 */
export async function enqueueEmail(data: EmailJobData): Promise<void> {
  const queue = getEmailQueue();

  await queue.add("send-email", data, {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 1000,
    },
  });

  logger.info("Email job enqueued", {
    to: data.to,
    subject: data.subject,
  });
}
