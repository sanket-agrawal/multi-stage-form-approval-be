import { prisma } from "@/infra/prisma";
import { ForbiddenError, NotFoundError } from "@/shared/middlewares/AppError";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AuditTimelineEntry {
  timestamp: Date;
  actor: {
    id: string;
    firstName: string;
    lastName: string;
  };
  action: string;
  stage: string | null;
  comment: string | null;
}

// ---------------------------------------------------------------------------
// Service: Get Submission Audit Trail
// ---------------------------------------------------------------------------

/**
 * Fetch the full audit trail for a submission.
 *
 * Authorization: only the submitter, an approver in the chain,
 * or a COMPANY_ADMIN may view the audit trail.
 *
 * Returns a chronologically sorted timeline of every action taken
 * on the submission — submissions, approvals, rejections, reassignments, etc.
 */
export async function getSubmissionAuditTrail(
  submissionId: string,
  userId: string,
  companyId: string,
  userRole: string,
): Promise<AuditTimelineEntry[]> {
  // 1. Verify the submission exists and belongs to the requester's company
  const submission = await prisma.submission.findFirst({
    where: { id: submissionId, companyId },
    select: {
      id: true,
      submitterId: true,
      approvals: {
        select: { approverId: true },
      },
    },
  });

  if (!submission) {
    throw new NotFoundError("Submission not found");
  }

  // 2. Authorization check
  const isSubmitter = submission.submitterId === userId;
  const isApprover = submission.approvals.some((a) => a.approverId === userId);
  const isAdmin = userRole === "ADMIN" || userRole === "SUPER_ADMIN";

  if (!isSubmitter && !isApprover && !isAdmin) {
    throw new ForbiddenError("You do not have access to this submission's audit trail");
  }

  // 3. Fetch all ApprovalLog entries with actor and stage info
  const logs = await prisma.approvalLog.findMany({
    where: { submissionId },
    orderBy: { createdAt: "asc" },
    select: {
      action: true,
      comment: true,
      stageOrder: true,
      createdAt: true,
      actor: {
        select: { id: true, firstName: true, lastName: true },
      },
    },
  });

  // 4. Fetch approval stage names for mapping stageOrder → stageName
  const approvals = await prisma.approval.findMany({
    where: { submissionId },
    select: { stageOrder: true, stageName: true },
  });

  const stageNameMap = new Map<number, string>();
  for (const approval of approvals) {
    stageNameMap.set(approval.stageOrder, approval.stageName);
  }

  // 5. Build timeline
  const timeline: AuditTimelineEntry[] = logs.map((log) => ({
    timestamp: log.createdAt,
    actor: log.actor,
    action: log.action,
    stage:
      log.stageOrder === 0 ? null : (stageNameMap.get(log.stageOrder) ?? `Stage ${log.stageOrder}`),
    comment: log.comment,
  }));

  logger.debug("Audit trail fetched", {
    submissionId,
    entryCount: timeline.length,
  });

  return timeline;
}
