import { Router, type Request, type Response, type NextFunction } from "express";
import { asyncHandler } from "@/shared/utils/asyncHandler";
import { authenticate } from "@/shared/middlewares/authenticate";
import { authorize } from "@/shared/middlewares/authorize";
import { listDeadLettersSchema } from "./deadLetters.schema";
import * as deadLettersController from "./deadLetters.controller";
import { errorResponse } from "@/shared/utils/apiResponse";
import { ZodError } from "zod";
import { logger } from "@/shared/utils/logger";

import type { validateRequest } from "@/shared/middlewares/validateRequest";

const router = Router();

// ---------------------------------------------------------------------------
// Helper: validate query params via Zod
// ---------------------------------------------------------------------------
function validateQuery(schema: Parameters<typeof validateRequest>[0]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      const parsed = schema.parse(req.query);
      req.query = parsed as Record<string, string>;
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const fieldErrors = err.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        }));

        logger.warn("Query validation failed", {
          path: req.path,
          errors: fieldErrors,
        });

        errorResponse(res, "Validation failed", 400, fieldErrors);
        return;
      }
      next(err);
    }
  };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/admin/dead-letters
 * Protected — SUPER_ADMIN only
 * List dead letter log entries with pagination.
 */
router.get(
  "/",
  authenticate,
  authorize("SUPER_ADMIN"),
  validateQuery(listDeadLettersSchema),
  asyncHandler(deadLettersController.listDeadLetters),
);

/**
 * POST /api/v1/admin/dead-letters/:id/retry
 * Protected — SUPER_ADMIN only
 * Re-queue a dead letter's original job payload.
 */
router.post(
  "/:id/retry",
  authenticate,
  authorize("SUPER_ADMIN"),
  asyncHandler(deadLettersController.retryDeadLetter),
);

export default router;
