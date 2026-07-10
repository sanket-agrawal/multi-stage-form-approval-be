import type { Prisma } from "@prisma/client";
import { prisma } from "@/infra/prisma";
import { getQueue } from "@/infra/bullmq";
import { logger } from "@/shared/utils/logger";
import { NotFoundError, ConflictError } from "@/shared/middlewares/AppError";
import type { ListDeadLettersInput } from "./deadLetters.schema";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DeadLetterItem {
  id: string;
  queue: string;
  jobId: string | null;
  jobName: string | null;
  payload: Record<string, unknown>;
  error: string;
  attempts: number;
  retried: boolean;
  retriedAt: Date | null;
  createdAt: Date;
}

// ---------------------------------------------------------------------------
// Service: List Dead Letters (paginated)
// ---------------------------------------------------------------------------

export async function listDeadLetters(
  input: ListDeadLettersInput,
): Promise<{ deadLetters: DeadLetterItem[]; total: number }> {
  const { page, limit, queue, retried } = input;
  const skip = (page - 1) * limit;

  const where: Prisma.DeadLetterLogWhereInput = {
    ...(queue ? { queue } : {}),
    ...(retried !== undefined ? { retried } : {}),
  };

  const [deadLetters, total] = await Promise.all([
    prisma.deadLetterLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.deadLetterLog.count({ where }),
  ]);

  const items: DeadLetterItem[] = deadLetters.map((dl) => ({
    id: dl.id,
    queue: dl.queue,
    jobId: dl.jobId,
    jobName: dl.jobName,
    payload: dl.payload as Record<string, unknown>,
    error: dl.error,
    attempts: dl.attempts,
    retried: dl.retried,
    retriedAt: dl.retriedAt,
    createdAt: dl.createdAt,
  }));

  return { deadLetters: items, total };
}

// ---------------------------------------------------------------------------
// Service: Retry a Dead Letter
// ---------------------------------------------------------------------------

export async function retryDeadLetter(deadLetterId: string): Promise<DeadLetterItem> {
  const deadLetter = await prisma.deadLetterLog.findUnique({
    where: { id: deadLetterId },
  });

  if (!deadLetter) {
    throw new NotFoundError("Dead letter entry not found");
  }

  if (deadLetter.retried) {
    throw new ConflictError("This dead letter has already been retried");
  }

  // Re-queue the original job payload to its original queue
  const queue = getQueue(deadLetter.queue);
  const payload = deadLetter.payload as Record<string, unknown>;

  await queue.add(
    deadLetter.jobName ?? `retry:${deadLetter.id}`,
    payload,
    {
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 1000,
      },
    },
  );

  // Mark as retried
  const updated = await prisma.deadLetterLog.update({
    where: { id: deadLetterId },
    data: {
      retried: true,
      retriedAt: new Date(),
    },
  });

  logger.info("Dead letter retried", {
    deadLetterId,
    queue: deadLetter.queue,
    jobName: deadLetter.jobName,
  });

  return {
    id: updated.id,
    queue: updated.queue,
    jobId: updated.jobId,
    jobName: updated.jobName,
    payload: updated.payload as Record<string, unknown>,
    error: updated.error,
    attempts: updated.attempts,
    retried: updated.retried,
    retriedAt: updated.retriedAt,
    createdAt: updated.createdAt,
  };
}
