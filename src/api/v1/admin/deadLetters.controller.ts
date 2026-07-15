import type { Request, Response } from "express";
import { successResponse, paginatedResponse } from "@/shared/utils/apiResponse";
import * as deadLettersService from "./deadLetters.service";
import type { ListDeadLettersInput } from "./deadLetters.schema";

// ---------------------------------------------------------------------------
// GET /api/v1/admin/dead-letters
// ---------------------------------------------------------------------------

/**
 * List dead letter log entries with pagination and filters.
 * SUPER_ADMIN only.
 */
export async function listDeadLetters(req: Request, res: Response): Promise<void> {
  const filters = req.query as unknown as ListDeadLettersInput;

  const { deadLetters, total } = await deadLettersService.listDeadLetters(filters);

  paginatedResponse(
    res,
    deadLetters,
    { page: filters.page, limit: filters.limit, total },
    "Dead letters retrieved successfully",
  );
}

// ---------------------------------------------------------------------------
// POST /api/v1/admin/dead-letters/:id/retry
// ---------------------------------------------------------------------------

/**
 * Retry a dead letter by re-queuing the original job payload.
 * SUPER_ADMIN only.
 */
export async function retryDeadLetter(req: Request, res: Response): Promise<void> {
  const deadLetterId = req.params["id"] as string;

  const result = await deadLettersService.retryDeadLetter(deadLetterId);

  successResponse(res, result, "Dead letter retried successfully");
}
