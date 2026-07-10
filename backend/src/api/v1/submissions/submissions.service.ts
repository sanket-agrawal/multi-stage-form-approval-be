import type { Prisma, SubmissionStatus, ApprovalStageStatus } from "@prisma/client";
import { prisma } from "@/infra/prisma";
import { logger } from "@/shared/utils/logger";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/shared/middlewares/AppError";
import { enqueueNotification } from "@/infra/notifications/notificationQueue";
import type { FormDefinition, FormField } from "@/shared/types/formSchema";
import type {
  CreateSubmissionInput,
  ApproveSubmissionInput,
  RejectSubmissionInput,
  ReassignApproverInput,
  ListSubmissionsInput,
} from "./submissions.schema";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Prisma transaction client type */
type TxClient = Omit<
  typeof prisma,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

interface ApprovalSummary {
  id: string;
  status: ApprovalStageStatus;
  stageOrder: number;
  stageName: string;
  comment: string | null;
  actedAt: Date | null;
  approver: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
}

interface SubmissionListItem {
  id: string;
  status: SubmissionStatus;
  currentStageOrder: number;
  createdAt: Date;
  form: { id: string; title: string };
  submitter: { id: string; firstName: string; lastName: string };
  currentApproval: {
    stageName: string;
    approver: { id: string; firstName: string; lastName: string };
  } | null;
}

interface SubmissionDetail {
  id: string;
  data: Record<string, unknown>;
  formSnapshot: FormDefinition;
  status: SubmissionStatus;
  currentStageOrder: number;
  createdAt: Date;
  updatedAt: Date;
  form: { id: string; title: string; description: string | null };
  submitter: { id: string; firstName: string; lastName: string; email: string };
  approvals: ApprovalSummary[];
  auditLog: Array<{
    id: string;
    action: string;
    comment: string | null;
    stageOrder: number;
    createdAt: Date;
    actor: { id: string; firstName: string; lastName: string };
  }>;
}

// ---------------------------------------------------------------------------
// Helpers: Cast to Prisma JSON
// ---------------------------------------------------------------------------

function toJsonValue(value: Record<string, unknown>): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

// ---------------------------------------------------------------------------
// Helpers: Schema validation
// ---------------------------------------------------------------------------

/**
 * Validate submitted data against the frozen form schema.
 * Throws BadRequestError with field-level details on failure.
 */
function validateSubmissionData(
  data: Record<string, unknown>,
  schema: FormDefinition,
): void {
  const errors: Array<{ field: string; message: string }> = [];

  for (const field of schema.fields) {
    const value = data[field.id];

    if (field.required && (value === undefined || value === null || value === "")) {
      errors.push({ field: field.label, message: `${field.label} is required` });
      continue;
    }

    if (value === undefined || value === null) continue;

    validateFieldType(field, value, errors);
  }

  if (errors.length > 0) {
    throw new BadRequestError(
      `Submission validation failed: ${errors.map((e) => e.message).join("; ")}`,
    );
  }
}

function validateFieldType(
  field: FormField,
  value: unknown,
  errors: Array<{ field: string; message: string }>,
): void {
  switch (field.type) {
    case "text":
    case "textarea":
      if (typeof value !== "string") {
        errors.push({ field: field.label, message: `${field.label} must be a string` });
      }
      break;
    case "number":
      if (typeof value !== "number" || Number.isNaN(value)) {
        errors.push({ field: field.label, message: `${field.label} must be a number` });
      }
      break;
    case "email":
      if (typeof value !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        errors.push({ field: field.label, message: `${field.label} must be a valid email` });
      }
      break;
    case "date":
      if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
        errors.push({ field: field.label, message: `${field.label} must be a valid date` });
      }
      break;
    case "dropdown":
      if (typeof value !== "string" || !field.options?.includes(value)) {
        errors.push({
          field: field.label,
          message: `${field.label} must be one of: ${field.options?.join(", ") ?? "N/A"}`,
        });
      }
      break;
    case "file":
      // File fields store a reference (string key); actual upload is handled elsewhere
      if (typeof value !== "string") {
        errors.push({ field: field.label, message: `${field.label} must be a file reference` });
      }
      break;
  }
}

// ---------------------------------------------------------------------------
// Service: Create Submission
// ---------------------------------------------------------------------------

export async function createSubmission(
  userId: string,
  companyId: string,
  input: CreateSubmissionInput,
): Promise<SubmissionDetail> {
  // 1. Fetch the published form with stages
  const form = await prisma.form.findFirst({
    where: { id: input.formId, status: "PUBLISHED" },
    include: {
      approvalStages: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          name: true,
          order: true,
          approverId: true,
        },
      },
    },
  });

  if (!form) {
    throw new NotFoundError("Form not found or not published");
  }

  if (form.approvalStages.length === 0) {
    throw new BadRequestError("Form has no approval stages configured");
  }

  // 2. Parse the frozen schema and validate submission data
  const formSchema = form.schema as unknown as FormDefinition;
  const submissionData = input.data as Record<string, unknown>;
  validateSubmissionData(submissionData, formSchema);

  // 3. Create submission + approval rows in a single transaction
  const submission = await prisma.$transaction(async (tx) => {
    const created = await tx.submission.create({
      data: {
        data: toJsonValue(submissionData),
        formSnapshot: toJsonValue(formSchema as unknown as Record<string, unknown>),
        status: "IN_REVIEW",
        currentStageOrder: 1,
        formId: form.id,
        submitterId: userId,
        companyId,
        approvals: {
          create: form.approvalStages.map((stage, idx) => ({
            status: idx === 0 ? ("PENDING" as const) : ("WAITING" as const),
            stageOrder: stage.order,
            stageName: stage.name,
            approverId: stage.approverId,
          })),
        },
      },
      include: submissionDetailInclude,
    });

    // Audit log: submission created
    await tx.approvalLog.create({
      data: {
        submissionId: created.id,
        actorId: userId,
        action: "SUBMITTED",
        stageOrder: 0,
        comment: null,
      },
    });

    return created;
  });

  // 4. Queue notification to stage 1 approver (outside transaction)
  const firstStage = form.approvalStages[0];
  if (firstStage) {
    const submitter = await prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true },
    });

    await enqueueNotification({
      type: "STAGE_PENDING",
      submissionId: submission.id,
      recipientId: firstStage.approverId,
      meta: {
        formTitle: form.title,
        stageName: firstStage.name,
        stageOrder: firstStage.order,
        submitterName: submitter
          ? `${submitter.firstName} ${submitter.lastName}`
          : "Unknown",
        companyId,
      },
    });
  }

  logger.info("Submission created", {
    submissionId: submission.id,
    formId: form.id,
    userId,
    stageCount: form.approvalStages.length,
  });

  return mapSubmissionDetail(submission);
}

// ---------------------------------------------------------------------------
// Service: Approve Submission
// ---------------------------------------------------------------------------

export async function approveSubmission(
  submissionId: string,
  userId: string,
  input: ApproveSubmissionInput,
): Promise<SubmissionDetail> {
  // 1. Fetch submission with current approval
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      form: { select: { id: true, title: true } },
      submitter: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  if (!submission) {
    throw new NotFoundError("Submission not found");
  }

  if (submission.status !== "IN_REVIEW") {
    throw new ConflictError(
      `Cannot approve: submission status is ${submission.status}, expected IN_REVIEW`,
    );
  }

  // 2. Use transaction with SELECT FOR UPDATE for concurrent safety
  const result = await prisma.$transaction(async (tx) => {
    // SELECT FOR UPDATE — lock the approval row to prevent concurrent actions
    const lockedApprovals = await tx.$queryRaw<
      Array<{ id: string; status: string; approver_id: string; stage_order: number; stage_name: string }>
    >`
      SELECT id, status, approver_id, stage_order, stage_name
      FROM approvals
      WHERE submission_id = ${submissionId}
        AND stage_order = ${submission.currentStageOrder}
      FOR UPDATE
    `;

    const currentApproval = lockedApprovals[0];
    if (!currentApproval) {
      throw new NotFoundError("Current approval stage not found");
    }

    // 3. Verify authorization: only assigned approver can approve
    if (currentApproval.approver_id !== userId) {
      throw new ForbiddenError("You are not the assigned approver for this stage");
    }

    // 4. Check status is still PENDING (concurrent safety)
    if (currentApproval.status !== "PENDING") {
      throw new ConflictError(
        `This stage has already been acted upon (status: ${currentApproval.status}). Another action may have been taken concurrently.`,
      );
    }

    // 5. Set approval to APPROVED
    await tx.approval.update({
      where: { id: currentApproval.id },
      data: {
        status: "APPROVED",
        comment: input.comment ?? null,
        actedAt: new Date(),
      },
    });

    // 6. Audit log
    await tx.approvalLog.create({
      data: {
        submissionId,
        actorId: userId,
        action: "APPROVED",
        stageOrder: currentApproval.stage_order,
        comment: input.comment ?? null,
      },
    });

    // 7. Progress the submission
    await progressSubmission(
      submissionId,
      currentApproval.stage_order,
      tx,
    );

    // Re-fetch the updated submission
    return tx.submission.findUnique({
      where: { id: submissionId },
      include: submissionDetailInclude,
    });
  });

  if (!result) {
    throw new NotFoundError("Submission not found after update");
  }

  // 8. Queue notifications (outside transaction)
  const approver = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true },
  });
  const approverName = approver
    ? `${approver.firstName} ${approver.lastName}`
    : "Unknown";

  // Notify submitter of stage approval
  await enqueueNotification({
    type: "STAGE_APPROVED",
    submissionId,
    recipientId: submission.submitter.id,
    meta: {
      formTitle: submission.form.title,
      stageName: result.approvals.find(
        (a) => a.stageOrder === submission.currentStageOrder,
      )?.stageName ?? "Unknown",
      stageOrder: submission.currentStageOrder,
      approverName,
      comment: input.comment,
      companyId: submission.companyId,
    },
  });

  // If submission completed, notify submitter
  if (result.status === "COMPLETED") {
    await enqueueNotification({
      type: "SUBMISSION_COMPLETED",
      submissionId,
      recipientId: submission.submitter.id,
      meta: {
        formTitle: submission.form.title,
        companyId: submission.companyId,
      },
    });
  }

  // If next stage is pending, notify next approver
  const nextPending = result.approvals.find((a) => a.status === "PENDING");
  if (nextPending) {
    await enqueueNotification({
      type: "STAGE_PENDING",
      submissionId,
      recipientId: nextPending.approverId,
      meta: {
        formTitle: submission.form.title,
        stageName: nextPending.stageName,
        stageOrder: nextPending.stageOrder,
        submitterName: `${submission.submitter.firstName} ${submission.submitter.lastName}`,
        companyId: submission.companyId,
      },
    });
  }

  logger.info("Submission approved at stage", {
    submissionId,
    stageOrder: submission.currentStageOrder,
    userId,
    newStatus: result.status,
  });

  return mapSubmissionDetail(result);
}

// ---------------------------------------------------------------------------
// Service: Reject Submission
// ---------------------------------------------------------------------------

export async function rejectSubmission(
  submissionId: string,
  userId: string,
  input: RejectSubmissionInput,
): Promise<SubmissionDetail> {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      form: { select: { id: true, title: true } },
      submitter: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  if (!submission) {
    throw new NotFoundError("Submission not found");
  }

  if (submission.status !== "IN_REVIEW") {
    throw new ConflictError(
      `Cannot reject: submission status is ${submission.status}, expected IN_REVIEW`,
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    // SELECT FOR UPDATE
    const lockedApprovals = await tx.$queryRaw<
      Array<{ id: string; status: string; approver_id: string; stage_order: number; stage_name: string }>
    >`
      SELECT id, status, approver_id, stage_order, stage_name
      FROM approvals
      WHERE submission_id = ${submissionId}
        AND stage_order = ${submission.currentStageOrder}
      FOR UPDATE
    `;

    const currentApproval = lockedApprovals[0];
    if (!currentApproval) {
      throw new NotFoundError("Current approval stage not found");
    }

    if (currentApproval.approver_id !== userId) {
      throw new ForbiddenError("You are not the assigned approver for this stage");
    }

    if (currentApproval.status !== "PENDING") {
      throw new ConflictError(
        `This stage has already been acted upon (status: ${currentApproval.status}).`,
      );
    }

    // Set approval to REJECTED
    await tx.approval.update({
      where: { id: currentApproval.id },
      data: {
        status: "REJECTED",
        comment: input.comment,
        actedAt: new Date(),
      },
    });

    // Set submission status to REJECTED
    await tx.submission.update({
      where: { id: submissionId },
      data: { status: "REJECTED" },
    });

    // Audit log
    await tx.approvalLog.create({
      data: {
        submissionId,
        actorId: userId,
        action: "REJECTED",
        stageOrder: currentApproval.stage_order,
        comment: input.comment,
      },
    });

    return tx.submission.findUnique({
      where: { id: submissionId },
      include: submissionDetailInclude,
    });
  });

  if (!result) {
    throw new NotFoundError("Submission not found after update");
  }

  // Queue rejection notification to submitter
  const approver = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true },
  });

  await enqueueNotification({
    type: "STAGE_REJECTED",
    submissionId,
    recipientId: submission.submitter.id,
    meta: {
      formTitle: submission.form.title,
      stageName: result.approvals.find(
        (a) => a.stageOrder === submission.currentStageOrder,
      )?.stageName ?? "Unknown",
      stageOrder: submission.currentStageOrder,
      approverName: approver
        ? `${approver.firstName} ${approver.lastName}`
        : "Unknown",
      comment: input.comment,
      companyId: submission.companyId,
    },
  });

  logger.info("Submission rejected", {
    submissionId,
    stageOrder: submission.currentStageOrder,
    userId,
  });

  return mapSubmissionDetail(result);
}

// ---------------------------------------------------------------------------
// Service: Cancel Submission
// ---------------------------------------------------------------------------

export async function cancelSubmission(
  submissionId: string,
  userId: string,
): Promise<SubmissionDetail> {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      form: { select: { id: true, title: true } },
    },
  });

  if (!submission) {
    throw new NotFoundError("Submission not found");
  }

  // Only submitter can cancel
  if (submission.submitterId !== userId) {
    throw new ForbiddenError("Only the submitter can cancel this submission");
  }

  // Can only cancel if still in early stages
  if (submission.status !== "PENDING" && submission.status !== "IN_REVIEW") {
    throw new ConflictError(
      `Cannot cancel: submission status is ${submission.status}. Only PENDING or IN_REVIEW submissions can be cancelled.`,
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.submission.update({
      where: { id: submissionId },
      data: { status: "CANCELLED" },
    });

    // Audit log
    await tx.approvalLog.create({
      data: {
        submissionId,
        actorId: userId,
        action: "CANCELLED",
        stageOrder: submission.currentStageOrder,
        comment: "Submission cancelled by submitter",
      },
    });

    return tx.submission.findUnique({
      where: { id: submissionId },
      include: submissionDetailInclude,
    });
  });

  if (!result) {
    throw new NotFoundError("Submission not found after update");
  }

  // Notify current stage approver about cancellation
  const currentApproval = result.approvals.find(
    (a) => a.stageOrder === submission.currentStageOrder,
  );
  if (currentApproval) {
    await enqueueNotification({
      type: "SUBMISSION_CANCELLED",
      submissionId,
      recipientId: currentApproval.approverId,
      meta: {
        formTitle: submission.form.title,
        companyId: submission.companyId,
      },
    });
  }

  logger.info("Submission cancelled", { submissionId, userId });

  return mapSubmissionDetail(result);
}

// ---------------------------------------------------------------------------
// Service: Reassign Approver
// ---------------------------------------------------------------------------

export async function reassignApprover(
  submissionId: string,
  companyId: string,
  userId: string,
  input: ReassignApproverInput,
): Promise<SubmissionDetail> {
  const submission = await prisma.submission.findFirst({
    where: { id: submissionId, companyId },
    include: {
      form: { select: { id: true, title: true } },
    },
  });

  if (!submission) {
    throw new NotFoundError("Submission not found");
  }

  if (submission.status !== "IN_REVIEW" && submission.status !== "PENDING") {
    throw new ConflictError(
      `Cannot reassign: submission status is ${submission.status}`,
    );
  }

  // Validate new approver exists in company and is active
  const newApprover = await prisma.user.findFirst({
    where: { id: input.newApproverId, companyId, isActive: true },
    select: { id: true, firstName: true, lastName: true },
  });

  if (!newApprover) {
    throw new BadRequestError(
      "New approver must be an active member of the company",
    );
  }

  // Find the approval to reassign
  const approval = await prisma.approval.findUnique({
    where: {
      submissionId_stageOrder: {
        submissionId,
        stageOrder: input.stageOrder,
      },
    },
  });

  if (!approval) {
    throw new NotFoundError(`Approval at stage ${input.stageOrder} not found`);
  }

  if (approval.status === "APPROVED" || approval.status === "REJECTED") {
    throw new ConflictError(
      `Cannot reassign: stage ${input.stageOrder} has already been ${approval.status.toLowerCase()}`,
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const oldApproverId = approval.approverId;

    await tx.approval.update({
      where: { id: approval.id },
      data: { approverId: input.newApproverId },
    });

    // Audit log
    await tx.approvalLog.create({
      data: {
        submissionId,
        actorId: userId,
        action: "REASSIGNED",
        stageOrder: input.stageOrder,
        comment: `Reassigned from ${oldApproverId} to ${input.newApproverId}`,
      },
    });

    return tx.submission.findUnique({
      where: { id: submissionId },
      include: submissionDetailInclude,
    });
  });

  if (!result) {
    throw new NotFoundError("Submission not found after update");
  }

  // Notify new approver if the stage is PENDING
  if (approval.status === "PENDING") {
    await enqueueNotification({
      type: "STAGE_PENDING",
      submissionId,
      recipientId: input.newApproverId,
      meta: {
        formTitle: submission.form.title,
        stageName: approval.stageName,
        stageOrder: approval.stageOrder,
        companyId,
      },
    });
  }

  logger.info("Approval reassigned", {
    submissionId,
    stageOrder: input.stageOrder,
    oldApproverId: approval.approverId,
    newApproverId: input.newApproverId,
    userId,
  });

  return mapSubmissionDetail(result);
}

// ---------------------------------------------------------------------------
// Service: List Submissions (paginated + filtered)
// ---------------------------------------------------------------------------

export async function listSubmissions(
  companyId: string,
  userId: string,
  userRole: string,
  input: ListSubmissionsInput,
): Promise<{ submissions: SubmissionListItem[]; total: number }> {
  const { page, limit, status, formId, dateFrom, dateTo } = input;
  const skip = (page - 1) * limit;

  // Build where clause: admins see all, members see own
  const where: Prisma.SubmissionWhereInput = {
    companyId,
    ...(status && { status }),
    ...(formId && { formId }),
    ...(dateFrom || dateTo
      ? {
          createdAt: {
            ...(dateFrom && { gte: dateFrom }),
            ...(dateTo && { lte: dateTo }),
          },
        }
      : {}),
  };

  // Members/Managers: only see their own submissions or submissions they are approving
  if (userRole !== "ADMIN" && userRole !== "SUPER_ADMIN") {
    where.OR = [
      { submitterId: userId },
      { approvals: { some: { approverId: userId } } },
    ];
  }

  const [submissions, total] = await Promise.all([
    prisma.submission.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
      select: {
        id: true,
        status: true,
        currentStageOrder: true,
        createdAt: true,
        form: { select: { id: true, title: true } },
        submitter: { select: { id: true, firstName: true, lastName: true } },
        approvals: {
          where: { status: "PENDING" },
          take: 1,
          select: {
            stageName: true,
            approver: { select: { id: true, firstName: true, lastName: true } },
          },
        },
      },
    }),
    prisma.submission.count({ where }),
  ]);

  const items: SubmissionListItem[] = submissions.map((s) => ({
    id: s.id,
    status: s.status,
    currentStageOrder: s.currentStageOrder,
    createdAt: s.createdAt,
    form: s.form,
    submitter: s.submitter,
    currentApproval: s.approvals[0]
      ? { stageName: s.approvals[0].stageName, approver: s.approvals[0].approver }
      : null,
  }));

  return { submissions: items, total };
}

// ---------------------------------------------------------------------------
// Service: Get Submission Detail
// ---------------------------------------------------------------------------

export async function getSubmissionDetail(
  submissionId: string,
  userId: string,
  companyId: string,
  userRole: string,
): Promise<SubmissionDetail> {
  const submission = await prisma.submission.findFirst({
    where: { id: submissionId, companyId },
    include: submissionDetailInclude,
  });

  if (!submission) {
    throw new NotFoundError("Submission not found");
  }

  // Authorization: submitter, any assigned approver, or admin
  const isSubmitter = submission.submitterId === userId;
  const isApprover = submission.approvals.some((a) => a.approverId === userId);
  const isAdmin = userRole === "ADMIN" || userRole === "SUPER_ADMIN";

  if (!isSubmitter && !isApprover && !isAdmin) {
    throw new ForbiddenError("You do not have access to this submission");
  }

  return mapSubmissionDetail(submission);
}

// ---------------------------------------------------------------------------
// Stage Progression Logic (private)
// ---------------------------------------------------------------------------

/**
 * Progress a submission after a stage is approved.
 *
 * Finds the next WAITING stage, sets it to PENDING, and advances
 * currentStageOrder. If no more stages exist, completes the submission.
 *
 * Must be called within a transaction.
 */
async function progressSubmission(
  submissionId: string,
  approvedStageOrder: number,
  tx: TxClient,
): Promise<void> {
  // Find the next WAITING approval
  const nextApproval = await tx.approval.findFirst({
    where: {
      submissionId,
      stageOrder: { gt: approvedStageOrder },
      status: "WAITING",
    },
    orderBy: { stageOrder: "asc" },
  });

  if (nextApproval) {
    // Advance to next stage
    await tx.approval.update({
      where: { id: nextApproval.id },
      data: { status: "PENDING" },
    });

    await tx.submission.update({
      where: { id: submissionId },
      data: { currentStageOrder: nextApproval.stageOrder },
    });
  } else {
    // All stages approved — complete the submission
    await tx.submission.update({
      where: { id: submissionId },
      data: { status: "COMPLETED" },
    });
  }
}

// ---------------------------------------------------------------------------
// Prisma include / mapping helpers
// ---------------------------------------------------------------------------

const submissionDetailInclude = {
  form: {
    select: { id: true, title: true, description: true },
  },
  submitter: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
  approvals: {
    orderBy: { stageOrder: "asc" as const },
    select: {
      id: true,
      status: true,
      stageOrder: true,
      stageName: true,
      comment: true,
      actedAt: true,
      approverId: true,
      approver: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
    },
  },
  approvalLogs: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      action: true,
      comment: true,
      stageOrder: true,
      createdAt: true,
      actor: {
        select: { id: true, firstName: true, lastName: true },
      },
    },
  },
} satisfies Prisma.SubmissionInclude;

type SubmissionWithDetails = Prisma.SubmissionGetPayload<{
  include: typeof submissionDetailInclude;
}>;

function mapSubmissionDetail(s: SubmissionWithDetails): SubmissionDetail {
  return {
    id: s.id,
    data: s.data as Record<string, unknown>,
    formSnapshot: s.formSnapshot as unknown as FormDefinition,
    status: s.status,
    currentStageOrder: s.currentStageOrder,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    form: s.form,
    submitter: s.submitter,
    approvals: s.approvals.map((a) => ({
      id: a.id,
      status: a.status,
      stageOrder: a.stageOrder,
      stageName: a.stageName,
      comment: a.comment,
      actedAt: a.actedAt,
      approver: a.approver,
    })),
    auditLog: s.approvalLogs.map((l) => ({
      id: l.id,
      action: l.action,
      comment: l.comment,
      stageOrder: l.stageOrder,
      createdAt: l.createdAt,
      actor: l.actor,
    })),
  };
}
