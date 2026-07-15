import { Router, type Request, type Response, type NextFunction } from "express";
import { asyncHandler } from "@/shared/utils/asyncHandler";
import { authenticate } from "@/shared/middlewares/authenticate";
import { authorize } from "@/shared/middlewares/authorize";
import { validateRequest } from "@/shared/middlewares/validateRequest";
import { checkPlanLimit } from "@/shared/middlewares/checkPlanLimit";
import {
  updateCompanySchema,
  inviteMemberSchema,
  acceptInviteSchema,
  updateMemberRoleSchema,
  paginationSchema,
} from "./company.schema";
import * as companyController from "./company.controller";
import { errorResponse } from "@/shared/utils/apiResponse";
import { ZodError } from "zod";
import { logger } from "@/shared/utils/logger";

const router = Router();

// ---------------------------------------------------------------------------
// Helper: validate query params via Zod (rather than body)
// ---------------------------------------------------------------------------
function validateQuery(schema: Parameters<typeof validateRequest>[0]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      const parsed = schema.parse(req.query);
      // Replace query with parsed (coerced) values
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
 * GET /api/v1/company
 * Protected — ADMIN / SUPER_ADMIN
 * Returns company details with subscription info.
 */
router.get(
  "/",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  asyncHandler(companyController.getCompany),
);

/**
 * PATCH /api/v1/company
 * Protected — ADMIN / SUPER_ADMIN
 * Update company settings (name, logoUrl, customEmailDomain).
 */
router.patch(
  "/",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateRequest(updateCompanySchema),
  asyncHandler(companyController.updateCompany),
);

/**
 * POST /api/v1/company/invite
 * Protected — ADMIN / SUPER_ADMIN
 * Send an invitation to a new member.
 * Plan limit enforced: FREE plan max 5 members.
 */
router.post(
  "/invite",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateRequest(inviteMemberSchema),
  checkPlanLimit("members"),
  asyncHandler(companyController.inviteMember),
);

/**
 * POST /api/v1/company/invite/accept
 * Public (token-gated) — Accept an invitation and create an account.
 */
router.post(
  "/invite/accept",
  validateRequest(acceptInviteSchema),
  asyncHandler(companyController.acceptInvite),
);

/**
 * GET /api/v1/company/members
 * Protected — ADMIN / SUPER_ADMIN
 * List company members with pagination.
 */
router.get(
  "/members",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateQuery(paginationSchema),
  asyncHandler(companyController.getMembers),
);

/**
 * PATCH /api/v1/company/members/:userId/role
 * Protected — ADMIN / SUPER_ADMIN
 * Update a member's role.
 */
router.patch(
  "/members/:userId/role",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  validateRequest(updateMemberRoleSchema),
  asyncHandler(companyController.updateMemberRole),
);

/**
 * DELETE /api/v1/company/members/:userId
 * Protected — ADMIN / SUPER_ADMIN
 * Soft-delete (deactivate) a member.
 */
router.delete(
  "/members/:userId",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  asyncHandler(companyController.removeMember),
);

export default router;
