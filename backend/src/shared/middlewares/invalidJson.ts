import type { Request, Response, NextFunction } from "express";
import { errorResponse } from "@/shared/utils/apiResponse";
import { logger } from "@/shared/utils/logger";

/**
 * Middleware to catch malformed JSON in request bodies.
 * Express's built-in json() parser emits a SyntaxError with `type: 'entity.parse.failed'`
 * when the body cannot be parsed. We intercept it and return a clean 400.
 */
export function invalidJson(
  err: SyntaxError & { status?: number; type?: string },
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (err instanceof SyntaxError && err.status === 400 && err.type === "entity.parse.failed") {
    logger.warn("Invalid JSON in request body", { error: err.message });
    errorResponse(res, "Invalid JSON in request body", 400);
    return;
  }

  next(err);
}
