import type { Request, Response } from "express";
import { successResponse, paginatedResponse } from "@/shared/utils/apiResponse";
import * as submissionsService from "./submissions.service";
import type {
  CreateSubmissionInput,
  ApproveSubmissionInput,
  RejectSubmissionInput,
  ReassignApproverInput,
  ListSubmissionsInput,
} from "./submissions.schema";

// ---------------------------------------------------------------------------
// POST /api/v1/submissions
// ---------------------------------------------------------------------------

/**
 * Create a new submission for a published form.
 */
export async function createSubmission(req: Request, res: Response): Promise<void> {
  const { userId, companyId } = req.user!;
  const data = req.body as CreateSubmissionInput;

  const submission = await submissionsService.createSubmission(userId, companyId, data);

  successResponse(res, submission, "Submission created successfully", 201);
}

// ---------------------------------------------------------------------------
// GET /api/v1/submissions
// ---------------------------------------------------------------------------

/**
 * List submissions with filters and pagination.
 * Admins see all; members see own + assigned approvals.
 */
export async function listSubmissions(req: Request, res: Response): Promise<void> {
  const { userId, companyId, role } = req.user!;
  const filters = req.query as unknown as ListSubmissionsInput;

  const { submissions, total } = await submissionsService.listSubmissions(
    companyId,
    userId,
    role,
    filters,
  );

  paginatedResponse(
    res,
    submissions,
    { page: filters.page, limit: filters.limit, total },
    "Submissions retrieved successfully",
  );
}

// ---------------------------------------------------------------------------
// GET /api/v1/submissions/:id
// ---------------------------------------------------------------------------

/**
 * Get full submission detail with approval history.
 */
export async function getSubmission(req: Request, res: Response): Promise<void> {
  const { userId, companyId, role } = req.user!;
  const submissionId = req.params["id"] as string;

  const submission = await submissionsService.getSubmissionDetail(
    submissionId,
    userId,
    companyId,
    role,
  );

  successResponse(res, submission, "Submission retrieved successfully");
}

// ---------------------------------------------------------------------------
// POST /api/v1/submissions/:id/approve
// ---------------------------------------------------------------------------

/**
 * Approve the current stage of a submission.
 * Only the assigned approver can perform this action.
 */
export async function approveSubmission(req: Request, res: Response): Promise<void> {
  const { userId } = req.user!;
  const submissionId = req.params["id"] as string;
  const data = req.body as ApproveSubmissionInput;

  const submission = await submissionsService.approveSubmission(submissionId, userId, data);

  successResponse(res, submission, "Stage approved successfully");
}

// ---------------------------------------------------------------------------
// POST /api/v1/submissions/:id/reject
// ---------------------------------------------------------------------------

/**
 * Reject the current stage of a submission.
 * Only the assigned approver can perform this action.
 */
export async function rejectSubmission(req: Request, res: Response): Promise<void> {
  const { userId } = req.user!;
  const submissionId = req.params["id"] as string;
  const data = req.body as RejectSubmissionInput;

  const submission = await submissionsService.rejectSubmission(submissionId, userId, data);

  successResponse(res, submission, "Submission rejected");
}

// ---------------------------------------------------------------------------
// POST /api/v1/submissions/:id/cancel
// ---------------------------------------------------------------------------

/**
 * Cancel a submission. Only the submitter can cancel, and only when PENDING/IN_REVIEW.
 */
export async function cancelSubmission(req: Request, res: Response): Promise<void> {
  const { userId } = req.user!;
  const submissionId = req.params["id"] as string;

  const submission = await submissionsService.cancelSubmission(submissionId, userId);

  successResponse(res, submission, "Submission cancelled");
}

// ---------------------------------------------------------------------------
// PATCH /api/v1/submissions/:id/reassign
// ---------------------------------------------------------------------------

/**
 * Reassign the approver for a specific stage. COMPANY_ADMIN only.
 */
export async function reassignApprover(req: Request, res: Response): Promise<void> {
  const { userId, companyId } = req.user!;
  const submissionId = req.params["id"] as string;
  const data = req.body as ReassignApproverInput;

  const submission = await submissionsService.reassignApprover(
    submissionId,
    companyId,
    userId,
    data,
  );

  successResponse(res, submission, "Approver reassigned successfully");
}
