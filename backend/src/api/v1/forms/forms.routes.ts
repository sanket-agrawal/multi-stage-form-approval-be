import { Router, type Request, type Response, type NextFunction } from "express";
import { asyncHandler } from "@/shared/utils/asyncHandler";
import { authenticate } from "@/shared/middlewares/authenticate";
import { authorize } from "@/shared/middlewares/authorize";
import { validateRequest } from "@/shared/middlewares/validateRequest";
import {
  createFormSchema,
  updateFormSchema,
  reorderStagesSchema,
  paginationSchema,
} from "./forms.schema";
import * as formsController from "./forms.controller";
import { errorResponse } from "@/shared/utils/apiResponse";
import { ZodError } from "zod";
import { logger } from "@/shared/utils/logger";

const router = Router();

// ---------------------------------------------------------------------------
// Helper: validate query params via Zod (same pattern as company routes)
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
 * POST /api/v1/forms
 * Protected — ADMIN / SUPER_ADMIN
 * Create a new form with fields and approval stages.
 */
router.post(
  "/",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateRequest(createFormSchema),
  asyncHandler(formsController.createForm),
);

/**
 * GET /api/v1/forms
 * Protected — ADMIN / SUPER_ADMIN
 * List all forms with pagination (summary fields only).
 */
router.get(
  "/",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateQuery(paginationSchema),
  asyncHandler(formsController.listForms),
);

/**
 * GET /api/v1/forms/:id
 * Protected — ADMIN / SUPER_ADMIN
 * Get a single form with full schema and stages.
 */
router.get(
  "/:id",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  asyncHandler(formsController.getForm),
);

/**
 * PATCH /api/v1/forms/:id
 * Protected — ADMIN / SUPER_ADMIN
 * Update a form (DRAFT only). PUBLISHED forms return 409.
 */
router.patch(
  "/:id",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateRequest(updateFormSchema),
  asyncHandler(formsController.updateForm),
);

/**
 * DELETE /api/v1/forms/:id
 * Protected — ADMIN / SUPER_ADMIN
 * Archive a form (soft delete).
 */
router.delete(
  "/:id",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  asyncHandler(formsController.deleteForm),
);

/**
 * POST /api/v1/forms/:id/publish
 * Protected — ADMIN / SUPER_ADMIN
 * Publish a form: freeze schema, generate publicId.
 * Plan enforcement is handled in the service layer.
 */
router.post(
  "/:id/publish",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  asyncHandler(formsController.publishForm),
);

/**
 * POST /api/v1/forms/:id/unpublish
 * Protected — ADMIN / SUPER_ADMIN
 * Unpublish a form (only if zero active submissions).
 */
router.post(
  "/:id/unpublish",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  asyncHandler(formsController.unpublishForm),
);

/**
 * PATCH /api/v1/forms/:id/stages/reorder
 * Protected — ADMIN / SUPER_ADMIN
 * Reorder approval stages atomically.
 */
router.patch(
  "/:id/stages/reorder",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateRequest(reorderStagesSchema),
  asyncHandler(formsController.reorderStages),
);

export default router;
