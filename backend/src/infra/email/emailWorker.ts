import type { Job } from "bullmq";
import { createWorker } from "@/infra/bullmq";
import { sendResendMail } from "@/infra/email/resend";
import { EMAIL_QUEUE_NAME, type EmailJobData } from "@/infra/email/emailQueue";
import { logger } from "@/shared/utils/logger";

/**
 * Start the BullMQ email worker.
 *
 * Processes jobs from the `email` queue by calling the Resend SDK.
 * On final failure (all retries exhausted), the job data is logged
 * as a dead-letter entry for manual inspection.
 *
 * Call this once during server bootstrap.
 */
export function startEmailWorker(): void {
  const worker = createWorker<EmailJobData>(
    EMAIL_QUEUE_NAME,
    async (job: Job<EmailJobData>) => {
      logger.debug("Processing email job", {
        jobId: job.id,
        to: job.data.to,
        subject: job.data.subject,
        attempt: job.attemptsMade + 1,
      });

      await sendResendMail({
        to: job.data.to,
        subject: job.data.subject,
        html: job.data.html,
        text: job.data.text,
        from: job.data.from,
      });
    },
    3, // concurrency
  );

  // Dead-letter logging: when all retries are exhausted
  worker.on("failed", (job, err) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 3)) {
      logger.error("📭 Email job moved to dead letter", {
        jobId: job.id,
        to: job.data.to,
        subject: job.data.subject,
        error: err.message,
        attempts: job.attemptsMade,
        data: JSON.stringify(job.data),
      });
    }
  });

  logger.info("✅ Email worker started");
}
