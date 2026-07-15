import type { Request, Response, NextFunction } from "express";
import { ZodError, type ZodType } from "zod";
import { errorResponse } from "@/shared/utils/apiResponse";
import { logger } from "@/shared/utils/logger";

/**
 * Generic Zod validation middleware factory.
 *
 * Validates `req.body` against the supplied Zod schema in strict mode
 * (unknown keys are rejected). On success the parsed & stripped body
 * replaces `req.body`; on failure a 400 with field-level errors is returned.
 *
 * Usage:
 *   router.post("/register", validateRequest(registerSchema), controller);
 */
export function validateRequest(schema: ZodType) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      const parsed = schema.parse(req.body);
      req.body = parsed;
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const fieldErrors = err.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        }));

        logger.warn("Request validation failed", {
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
