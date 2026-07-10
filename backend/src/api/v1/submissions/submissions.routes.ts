import { Router, type Request, type Response, type NextFunction } from "express";
import { asyncHandler } from "@/shared/utils/asyncHandler";
import { authenticate } from "@/shared/middlewares/authenticate";
import { authorize } from "@/shared/middlewares/authorize";
import { validateRequest } from "@/shared/middlewares/validateRequest";
import {
  createSubmissionSchema,
  approveSubmissionSchema,
  rejectSubmissionSchema,
  reassignApproverSchema,
  listSubmissionsSchema,
} from "./submissions.schema";
import * as submissionsController from "./submissions.controller";
import * as auditController from "./audit.controller";
import * as pdfExportController from "./pdfExport.controller";
import { errorResponse } from "@/shared/utils/apiResponse";
import { ZodError } from "zod";
import { logger } from "@/shared/utils/logger";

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
 * POST /api/v1/submissions
 * Protected — any authenticated user
 * Create a new form submission.
 */
router.post(
  "/",
  authenticate,
  validateRequest(createSubmissionSchema),
  asyncHandler(submissionsController.createSubmission),
);

/**
 * GET /api/v1/submissions
 * Protected — ADMIN sees all, MEMBER/MANAGER see own + assigned
 * List submissions with filters and pagination.
 */
router.get(
  "/",
  authenticate,
  validateQuery(listSubmissionsSchema),
  asyncHandler(submissionsController.listSubmissions),
);

/**
 * GET /api/v1/submissions/:id
 * Protected — submitter, approver, or admin
 * Get full submission detail with approval history.
 */
router.get(
  "/:id",
  authenticate,
  asyncHandler(submissionsController.getSubmission),
);

/**
 * POST /api/v1/submissions/:id/approve
 * Protected — assigned approver only (enforced in service)
 * Approve the current pending stage.
 */
router.post(
  "/:id/approve",
  authenticate,
  validateRequest(approveSubmissionSchema),
  asyncHandler(submissionsController.approveSubmission),
);

/**
 * POST /api/v1/submissions/:id/reject
 * Protected — assigned approver only (enforced in service)
 * Reject the current pending stage (comment required).
 */
router.post(
  "/:id/reject",
  authenticate,
  validateRequest(rejectSubmissionSchema),
  asyncHandler(submissionsController.rejectSubmission),
);

/**
 * POST /api/v1/submissions/:id/cancel
 * Protected — submitter only (enforced in service)
 * Cancel a submission (only PENDING/IN_REVIEW).
 */
router.post(
  "/:id/cancel",
  authenticate,
  asyncHandler(submissionsController.cancelSubmission),
);

/**
 * PATCH /api/v1/submissions/:id/reassign
 * Protected — ADMIN / SUPER_ADMIN only
 * Reassign the approver for a specific stage.
 */
router.patch(
  "/:id/reassign",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateRequest(reassignApproverSchema),
  asyncHandler(submissionsController.reassignApprover),
);

/**
 * GET /api/v1/submissions/:id/audit
 * Protected — submitter, approver in chain, or COMPANY_ADMIN
 * Get chronological audit trail for a submission.
 */
router.get(
  "/:id/audit",
  authenticate,
  asyncHandler(auditController.getAuditTrail),
);

/**
 * GET /api/v1/submissions/:id/export/pdf
 * Protected — submitter, approver in chain, or COMPANY_ADMIN
 * Download a PDF report for a submission.
 */
router.get(
  "/:id/export/pdf",
  authenticate,
  asyncHandler(pdfExportController.exportPdf),
);

export default router;
