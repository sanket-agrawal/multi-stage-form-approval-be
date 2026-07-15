import { prisma } from "@/infra/prisma";
import { logger } from "@/shared/utils/logger";
import { Prisma } from "@prisma/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface StatusCount {
  status: string;
  count: number;
}

interface FormSubmissionCount {
  formId: string;
  formTitle: string;
  count: number;
}

interface ApprovalBottleneck {
  stageName: string;
  avgPendingHours: number;
}

export interface AnalyticsOverview {
  submissionsByStatus: StatusCount[];
  avgCompletionTimeHours: number | null;
  topForms: FormSubmissionCount[];
  approvalBottlenecks: ApprovalBottleneck[];
}

// ---------------------------------------------------------------------------
// Service: Get Analytics Overview
// ---------------------------------------------------------------------------

/**
 * Generate analytics overview for a company.
 *
 * Includes:
 * - Submissions grouped by status
 * - Average time from submission to completion (hours)
 * - Forms with most submissions
 * - Approval bottlenecks (stages with highest avg pending time)
 */
export async function getAnalyticsOverview(companyId: string): Promise<AnalyticsOverview> {
  const [submissionsByStatus, avgCompletionTime, topForms, approvalBottlenecks] = await Promise.all(
    [
      getSubmissionsByStatus(companyId),
      getAvgCompletionTime(companyId),
      getTopForms(companyId),
      getApprovalBottlenecks(companyId),
    ],
  );

  logger.debug("Analytics overview generated", { companyId });

  return {
    submissionsByStatus,
    avgCompletionTimeHours: avgCompletionTime,
    topForms,
    approvalBottlenecks,
  };
}

// ---------------------------------------------------------------------------
// Query: Submissions by Status
// ---------------------------------------------------------------------------

async function getSubmissionsByStatus(companyId: string): Promise<StatusCount[]> {
  const groups = await prisma.submission.groupBy({
    by: ["status"],
    where: { companyId },
    _count: { status: true },
    orderBy: { _count: { status: "desc" } },
  });

  return groups.map((g) => ({
    status: g.status,
    count: g._count.status,
  }));
}

// ---------------------------------------------------------------------------
// Query: Average Completion Time
// ---------------------------------------------------------------------------

async function getAvgCompletionTime(companyId: string): Promise<number | null> {
  // Use raw query for efficient date arithmetic
  const result = await prisma.$queryRaw<Array<{ avg_hours: number | null }>>(Prisma.sql`
    SELECT
      ROUND(
        AVG(EXTRACT(EPOCH FROM (updated_at - created_at)) / 3600)::numeric,
        2
      ) as avg_hours
    FROM submissions
    WHERE company_id = ${companyId}
      AND status = 'COMPLETED'
  `);

  return result[0]?.avg_hours ?? null;
}

// ---------------------------------------------------------------------------
// Query: Top Forms by Submission Count
// ---------------------------------------------------------------------------

async function getTopForms(companyId: string): Promise<FormSubmissionCount[]> {
  const groups = await prisma.submission.groupBy({
    by: ["formId"],
    where: { companyId },
    _count: { formId: true },
    orderBy: { _count: { formId: "desc" } },
    take: 10,
  });

  if (groups.length === 0) {
    return [];
  }

  // Fetch form titles
  const formIds = groups.map((g) => g.formId);
  const forms = await prisma.form.findMany({
    where: { id: { in: formIds } },
    select: { id: true, title: true },
  });

  const formMap = new Map(forms.map((f) => [f.id, f.title]));

  return groups.map((g) => ({
    formId: g.formId,
    formTitle: formMap.get(g.formId) ?? "Unknown Form",
    count: g._count.formId,
  }));
}

// ---------------------------------------------------------------------------
// Query: Approval Bottlenecks
// ---------------------------------------------------------------------------

async function getApprovalBottlenecks(companyId: string): Promise<ApprovalBottleneck[]> {
  // Find stages with the highest average pending time
  // We look at APPROVED or REJECTED approvals to measure how long they were pending
  const result = await prisma.$queryRaw<
    Array<{ stage_name: string; avg_pending_hours: number }>
  >(Prisma.sql`
    SELECT
      a.stage_name,
      ROUND(
        AVG(EXTRACT(EPOCH FROM (a.acted_at - a.created_at)) / 3600)::numeric,
        2
      ) as avg_pending_hours
    FROM approvals a
    JOIN submissions s ON s.id = a.submission_id
    WHERE s.company_id = ${companyId}
      AND a.status IN ('APPROVED', 'REJECTED')
      AND a.acted_at IS NOT NULL
    GROUP BY a.stage_name
    ORDER BY avg_pending_hours DESC
    LIMIT 10
  `);

  return result.map((r) => ({
    stageName: r.stage_name,
    avgPendingHours: Number(r.avg_pending_hours),
  }));
}
