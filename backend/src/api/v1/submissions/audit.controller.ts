import type { Request, Response } from "express";
import { successResponse } from "@/shared/utils/apiResponse";
import * as auditService from "./audit.service";

// ---------------------------------------------------------------------------
// GET /api/v1/submissions/:id/audit
// ---------------------------------------------------------------------------

/**
 * Fetch the audit trail for a submission.
 *
 * Returns a chronological timeline of all actions taken on the submission,
 * including actor name, action, stage, comment, and timestamp.
 */
export async function getAuditTrail(req: Request, res: Response): Promise<void> {
  const { userId, companyId, role } = req.user!;
  const submissionId = req.params["id"] as string;

  const timeline = await auditService.getSubmissionAuditTrail(
    submissionId,
    userId,
    companyId,
    role,
  );

  successResponse(res, { timeline }, "Audit trail retrieved successfully");
}
