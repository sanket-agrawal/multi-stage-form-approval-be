import { z } from "zod";

// ---------------------------------------------------------------------------
// GET /api/v1/admin/dead-letters — List dead letter logs
// ---------------------------------------------------------------------------

export const listDeadLettersSchema = z.object({
  page: z.coerce
    .number()
    .int("Page must be an integer")
    .positive("Page must be positive")
    .default(1),
  limit: z.coerce
    .number()
    .int("Limit must be an integer")
    .positive("Limit must be positive")
    .max(100, "Limit cannot exceed 100")
    .default(20),
  queue: z.string().optional(),
  retried: z
    .enum(["true", "false"])
    .transform((val) => val === "true")
    .optional(),
});

export type ListDeadLettersInput = z.infer<typeof listDeadLettersSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/admin/dead-letters/:id/retry — Retry a dead letter
// ---------------------------------------------------------------------------

export const retryDeadLetterSchema = z.object({}).strict();

export type RetryDeadLetterInput = z.infer<typeof retryDeadLetterSchema>;
