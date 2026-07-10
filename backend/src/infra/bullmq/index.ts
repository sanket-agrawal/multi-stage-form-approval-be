import { Queue, Worker, type Job, type ConnectionOptions } from "bullmq";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Connection config — shared between queues and workers
// ---------------------------------------------------------------------------
function getConnection(): ConnectionOptions {
  return {
    host: process.env["REDIS_HOST"] ?? "localhost",
    port: parseInt(process.env["REDIS_PORT"] ?? "6379", 10),
    password: process.env["REDIS_PASSWORD"] || undefined,
  };
}

// ---------------------------------------------------------------------------
// Queue Registry — keeps track of all created queues for graceful shutdown
// ---------------------------------------------------------------------------
const queues: Map<string, Queue> = new Map();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const workers: Map<string, Worker<any, any, string>> = new Map();

/**
 * Create (or retrieve) a named BullMQ queue.
 */
export function getQueue(name: string): Queue {
  const existing = queues.get(name);
  if (existing) {
    return existing;
  }

  const queue = new Queue(name, {
    connection: getConnection(),
    defaultJobOptions: {
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 1000,
      },
    },
  });

  queues.set(name, queue);
  logger.info(`BullMQ queue created: ${name}`);

  return queue;
}

/**
 * Create a BullMQ worker for a named queue.
 */
export function createWorker<TData = unknown>(
  queueName: string,
  processor: (job: Job<TData>) => Promise<void>,
  concurrency = 5,
): Worker<TData> {
  const worker = new Worker<TData>(queueName, processor, {
    connection: getConnection(),
    concurrency,
  });

  worker.on("completed", (job) => {
    logger.debug(`Job completed: ${queueName}/${job.id}`);
  });

  worker.on("failed", (job, err) => {
    logger.error(`Job failed: ${queueName}/${job?.id}`, {
      error: err.message,
      attempts: job?.attemptsMade,
    });
  });

  worker.on("error", (err) => {
    logger.error(`Worker error: ${queueName}`, { error: err.message });
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  workers.set(queueName, worker as Worker<any, any, string>);
  logger.info(`BullMQ worker started: ${queueName} (concurrency: ${concurrency})`);

  return worker;
}

/**
 * Gracefully close all queues and workers.
 */
export async function shutdownBullMQ(): Promise<void> {
  const closePromises: Promise<void>[] = [];

  for (const [name, worker] of workers) {
    logger.info(`Closing worker: ${name}`);
    closePromises.push(worker.close());
  }

  for (const [name, queue] of queues) {
    logger.info(`Closing queue: ${name}`);
    closePromises.push(queue.close());
  }

  await Promise.all(closePromises);
  workers.clear();
  queues.clear();

  logger.info("All BullMQ queues and workers shut down");
}
