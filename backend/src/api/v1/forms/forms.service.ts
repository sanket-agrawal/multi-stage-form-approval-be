import { createId } from "@paralleldrive/cuid2";
import type { Prisma, FormStatus } from "@prisma/client";
import { prisma } from "@/infra/prisma";
import { logger } from "@/shared/utils/logger";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  PaymentRequiredError,
} from "@/shared/middlewares/AppError";
import type { FormField, StageConfig, FormDefinition } from "@/shared/types/formSchema";
import type {
  CreateFormInput,
  UpdateFormInput,
  ReorderStagesInput,
} from "./forms.schema";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PUBLIC_ID_LENGTH = 10;
const PUBLIC_ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Generate a nanoid-style public ID. */
function generatePublicId(): string {
  let id = "";
  for (let i = 0; i < PUBLIC_ID_LENGTH; i++) {
    id += PUBLIC_ID_ALPHABET.charAt(
      Math.floor(Math.random() * PUBLIC_ID_ALPHABET.length),
    );
  }
  return id;
}

// ---------------------------------------------------------------------------
// Prisma select/include helpers (reused across queries)
// ---------------------------------------------------------------------------

const approvalStageSelect = {
  id: true,
  name: true,
  order: true,
  approverId: true,
  isRequired: true,
} satisfies Prisma.ApprovalStageSelect;

const formWithStagesInclude = {
  approvalStages: {
    orderBy: { order: "asc" as const },
    select: approvalStageSelect,
  },
} satisfies Prisma.FormInclude;

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

interface FormListItem {
  id: string;
  title: string;
  status: FormStatus;
  publicId: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: { submissions: number };
}

interface StageResponse {
  id: string;
  name: string;
  order: number;
  approverId: string;
  isRequired: boolean;
}

interface FormDetailResponse {
  id: string;
  title: string;
  description: string | null;
  status: FormStatus;
  publicId: string | null;
  schema: FormDefinition;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  stages: StageResponse[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Validate that all approverIds belong to active users in the same company.
 */
async function validateApproverIds(
  companyId: string,
  approverIds: string[],
): Promise<void> {
  if (approverIds.length === 0) return;

  const uniqueIds = [...new Set(approverIds)];
  const users = await prisma.user.findMany({
    where: {
      id: { in: uniqueIds },
      companyId,
      isActive: true,
    },
    select: { id: true },
  });

  const foundIds = new Set(users.map((u) => u.id));
  const missing = uniqueIds.filter((id) => !foundIds.has(id));

  if (missing.length > 0) {
    throw new BadRequestError(
      `Invalid approver IDs: ${missing.join(", ")}. Approvers must be active members of your company.`,
    );
  }
}

/**
 * Build FormField array from input, generating server-side IDs.
 */
function buildFields(
  fields: CreateFormInput["fields"],
): FormField[] {
  return fields.map((f) => ({
    id: createId(),
    label: f.label,
    type: f.type,
    required: f.required,
    placeholder: f.placeholder,
    helpText: f.helpText,
    options: f.options,
    fileConfig: f.fileConfig,
    order: f.order,
  }));
}

/**
 * Cast an object to Prisma-compatible InputJsonValue.
 */
function toJsonValue(value: Record<string, unknown>): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

// ---------------------------------------------------------------------------
// Service: Create Form
// ---------------------------------------------------------------------------

export async function createForm(
  companyId: string,
  userId: string,
  data: CreateFormInput,
): Promise<FormDetailResponse> {
  // Validate all approverIds
  const approverIds = data.stages.map((s) => s.approverId);
  await validateApproverIds(companyId, approverIds);

  // Build the form schema with server-generated field IDs
  const fields = buildFields(data.fields);
  const stages: StageConfig[] = data.stages.map((s) => ({
    id: createId(),
    name: s.name,
    order: s.order,
    approverId: s.approverId,
  }));

  const formDefinition: FormDefinition = { fields, stages };

  // Create form + stages in a transaction
  const form = await prisma.$transaction(async (tx) => {
    const created = await tx.form.create({
      data: {
        title: data.title,
        description: data.description,
        schema: toJsonValue(formDefinition as unknown as Record<string, unknown>),
        companyId,
        approvalStages: {
          create: stages.map((s) => ({
            id: s.id,
            name: s.name,
            order: s.order,
            approverId: s.approverId,
          })),
        },
      },
      include: formWithStagesInclude,
    });

    // Audit log
    await tx.formAuditLog.create({
      data: {
        formId: created.id,
        userId,
        action: "CREATE",
        diff: toJsonValue({
          title: data.title,
          fieldCount: fields.length,
          stageCount: stages.length,
        }),
      },
    });

    return created;
  });

  logger.info("Form created", {
    formId: form.id,
    companyId,
    userId,
    title: data.title,
  });

  return {
    id: form.id,
    title: form.title,
    description: form.description,
    status: form.status,
    publicId: form.publicId,
    schema: formDefinition,
    version: form.version,
    createdAt: form.createdAt,
    updatedAt: form.updatedAt,
    stages: form.approvalStages,
  };
}

// ---------------------------------------------------------------------------
// Service: List Forms (paginated)
// ---------------------------------------------------------------------------

export async function listForms(
  companyId: string,
  page: number,
  limit: number,
): Promise<{ forms: FormListItem[]; total: number }> {
  const skip = (page - 1) * limit;

  const [forms, total] = await Promise.all([
    prisma.form.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
      select: {
        id: true,
        title: true,
        status: true,
        publicId: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { submissions: true } },
      },
    }),
    prisma.form.count({ where: { companyId } }),
  ]);

  return { forms, total };
}

// ---------------------------------------------------------------------------
// Service: Get Form By ID
// ---------------------------------------------------------------------------

export async function getFormById(
  companyId: string,
  formId: string,
): Promise<FormDetailResponse> {
  const form = await prisma.form.findFirst({
    where: { id: formId, companyId },
    include: formWithStagesInclude,
  });

  if (!form) {
    throw new NotFoundError("Form not found");
  }

  return {
    id: form.id,
    title: form.title,
    description: form.description,
    status: form.status,
    publicId: form.publicId,
    schema: form.schema as unknown as FormDefinition,
    version: form.version,
    createdAt: form.createdAt,
    updatedAt: form.updatedAt,
    stages: form.approvalStages,
  };
}

// ---------------------------------------------------------------------------
// Service: Update Form
// ---------------------------------------------------------------------------

export async function updateForm(
  companyId: string,
  formId: string,
  userId: string,
  data: UpdateFormInput,
): Promise<FormDetailResponse> {
  // Find the form scoped to company
  const existing = await prisma.form.findFirst({
    where: { id: formId, companyId },
    include: {
      approvalStages: {
        orderBy: { order: "asc" },
      },
    },
  });

  if (!existing) {
    throw new NotFoundError("Form not found");
  }

  // Block updates to PUBLISHED forms
  if (existing.status === "PUBLISHED") {
    throw new ConflictError(
      "Cannot edit a published form. Unpublish it first to make changes.",
    );
  }

  // Validate approverIds if stages are being updated
  if (data.stages) {
    const approverIds = data.stages.map((s) => s.approverId);
    await validateApproverIds(companyId, approverIds);
  }

  // Build diff for audit log
  const diff: Record<string, unknown> = {};
  if (data.title !== undefined && data.title !== existing.title) {
    diff["title"] = { old: existing.title, new: data.title };
  }
  if (data.description !== undefined && data.description !== existing.description) {
    diff["description"] = { old: existing.description, new: data.description };
  }
  if (data.fields !== undefined) {
    diff["fields"] = "updated";
  }
  if (data.stages !== undefined) {
    diff["stages"] = "updated";
  }

  // Build the updated schema
  const existingSchema = existing.schema as unknown as FormDefinition;

  const updatedFields = data.fields
    ? buildFields(data.fields)
    : existingSchema.fields;

  const updatedStages: StageConfig[] = data.stages
    ? data.stages.map((s) => ({
        id: createId(),
        name: s.name,
        order: s.order,
        approverId: s.approverId,
      }))
    : existingSchema.stages;

  const updatedDefinition: FormDefinition = {
    fields: updatedFields,
    stages: updatedStages,
  };

  // Update form + stages in a transaction
  const form = await prisma.$transaction(async (tx) => {
    // If stages are being replaced, delete old ones and create new ones
    if (data.stages) {
      await tx.approvalStage.deleteMany({
        where: { formId },
      });

      for (const stage of updatedStages) {
        await tx.approvalStage.create({
          data: {
            id: stage.id,
            name: stage.name,
            order: stage.order,
            approverId: stage.approverId,
            formId,
          },
        });
      }
    }

    const updated = await tx.form.update({
      where: { id: formId },
      data: {
        ...(data.title !== undefined && { title: data.title }),
        ...(data.description !== undefined && { description: data.description }),
        schema: toJsonValue(updatedDefinition as unknown as Record<string, unknown>),
        version: { increment: 1 },
      },
      include: formWithStagesInclude,
    });

    // Audit log
    if (Object.keys(diff).length > 0) {
      await tx.formAuditLog.create({
        data: {
          formId,
          userId,
          action: "UPDATE",
          diff: toJsonValue(diff),
        },
      });
    }

    return updated;
  });

  logger.info("Form updated", {
    formId,
    companyId,
    userId,
    changedFields: Object.keys(diff),
  });

  return {
    id: form.id,
    title: form.title,
    description: form.description,
    status: form.status,
    publicId: form.publicId,
    schema: updatedDefinition,
    version: form.version,
    createdAt: form.createdAt,
    updatedAt: form.updatedAt,
    stages: form.approvalStages,
  };
}

// ---------------------------------------------------------------------------
// Service: Delete Form (archive)
// ---------------------------------------------------------------------------

export async function deleteForm(
  companyId: string,
  formId: string,
  userId: string,
): Promise<{ id: string; status: FormStatus }> {
  const form = await prisma.form.findFirst({
    where: { id: formId, companyId },
  });

  if (!form) {
    throw new NotFoundError("Form not found");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const archived = await tx.form.update({
      where: { id: formId },
      data: { status: "ARCHIVED" },
      select: { id: true, status: true },
    });

    await tx.formAuditLog.create({
      data: {
        formId,
        userId,
        action: "DELETE",
        diff: toJsonValue({ previousStatus: form.status }),
      },
    });

    return archived;
  });

  logger.info("Form archived (soft delete)", {
    formId,
    companyId,
    userId,
  });

  return updated;
}

// ---------------------------------------------------------------------------
// Service: Publish Form
// ---------------------------------------------------------------------------

export async function publishForm(
  companyId: string,
  formId: string,
  userId: string,
): Promise<FormDetailResponse> {
  const form = await prisma.form.findFirst({
    where: { id: formId, companyId },
    include: formWithStagesInclude,
  });

  if (!form) {
    throw new NotFoundError("Form not found");
  }

  if (form.status === "PUBLISHED") {
    throw new ConflictError("Form is already published");
  }

  if (form.status === "ARCHIVED") {
    throw new BadRequestError(
      "Cannot publish an archived form. Restore it to draft first.",
    );
  }

  // Plan enforcement: FREE plan max 1 published form
  const subscription = await prisma.subscription.findUnique({
    where: { companyId },
  });

  const plan = subscription?.plan ?? "FREE";

  if (plan === "FREE") {
    const publishedCount = await prisma.form.count({
      where: { companyId, status: "PUBLISHED" },
    });

    if (publishedCount >= 1) {
      throw new PaymentRequiredError(
        "Free plan allows only 1 published form. Please upgrade your plan to publish more forms.",
      );
    }
  }

  // Validate that the form has at least one stage
  if (form.approvalStages.length === 0) {
    throw new BadRequestError(
      "Cannot publish a form without approval stages. Add at least one stage.",
    );
  }

  // Generate a unique publicId
  const publicId = generatePublicId();

  const published = await prisma.$transaction(async (tx) => {
    const updated = await tx.form.update({
      where: { id: formId },
      data: {
        status: "PUBLISHED",
        publicId,
      },
      include: formWithStagesInclude,
    });

    await tx.formAuditLog.create({
      data: {
        formId,
        userId,
        action: "PUBLISH",
        diff: toJsonValue({ publicId, version: updated.version }),
      },
    });

    return updated;
  });

  logger.info("Form published", {
    formId,
    companyId,
    userId,
    publicId,
  });

  return {
    id: published.id,
    title: published.title,
    description: published.description,
    status: published.status,
    publicId: published.publicId,
    schema: published.schema as unknown as FormDefinition,
    version: published.version,
    createdAt: published.createdAt,
    updatedAt: published.updatedAt,
    stages: published.approvalStages,
  };
}

// ---------------------------------------------------------------------------
// Service: Unpublish Form (back to DRAFT)
// ---------------------------------------------------------------------------

export async function unpublishForm(
  companyId: string,
  formId: string,
  userId: string,
): Promise<FormDetailResponse> {
  const form = await prisma.form.findFirst({
    where: { id: formId, companyId },
    include: {
      ...formWithStagesInclude,
      _count: {
        select: {
          submissions: {
            where: {
              status: { in: ["PENDING", "IN_REVIEW"] },
            },
          },
        },
      },
    },
  });

  if (!form) {
    throw new NotFoundError("Form not found");
  }

  if (form.status !== "PUBLISHED") {
    throw new BadRequestError("Only published forms can be unpublished");
  }

  // Block unpublish if there are active submissions
  if (form._count.submissions > 0) {
    throw new ConflictError(
      `Cannot unpublish: ${form._count.submissions} active submission(s) exist. Resolve them first.`,
    );
  }

  const unpublished = await prisma.$transaction(async (tx) => {
    const updated = await tx.form.update({
      where: { id: formId },
      data: {
        status: "DRAFT",
        publicId: null,
      },
      include: formWithStagesInclude,
    });

    await tx.formAuditLog.create({
      data: {
        formId,
        userId,
        action: "UNPUBLISH",
        diff: toJsonValue({ previousPublicId: form.publicId ?? "none" }),
      },
    });

    return updated;
  });

  logger.info("Form unpublished", {
    formId,
    companyId,
    userId,
  });

  return {
    id: unpublished.id,
    title: unpublished.title,
    description: unpublished.description,
    status: unpublished.status,
    publicId: unpublished.publicId,
    schema: unpublished.schema as unknown as FormDefinition,
    version: unpublished.version,
    createdAt: unpublished.createdAt,
    updatedAt: unpublished.updatedAt,
    stages: unpublished.approvalStages,
  };
}

// ---------------------------------------------------------------------------
// Service: Reorder Stages
// ---------------------------------------------------------------------------

export async function reorderStages(
  companyId: string,
  formId: string,
  userId: string,
  data: ReorderStagesInput,
): Promise<FormDetailResponse> {
  const form = await prisma.form.findFirst({
    where: { id: formId, companyId },
    include: {
      approvalStages: true,
    },
  });

  if (!form) {
    throw new NotFoundError("Form not found");
  }

  if (form.status === "PUBLISHED") {
    throw new ConflictError(
      "Cannot reorder stages on a published form. Unpublish it first.",
    );
  }

  // Validate all stageIds belong to this form
  const existingStageIds = new Set(form.approvalStages.map((s) => s.id));
  const requestedIds = data.stages.map((s) => s.stageId);

  for (const stageId of requestedIds) {
    if (!existingStageIds.has(stageId)) {
      throw new BadRequestError(`Stage ID "${stageId}" does not belong to this form`);
    }
  }

  if (requestedIds.length !== existingStageIds.size) {
    throw new BadRequestError(
      `All ${existingStageIds.size} stages must be included in the reorder request`,
    );
  }

  // Atomically reorder in a transaction
  const result = await prisma.$transaction(async (tx) => {
    // Set all orders to negative to avoid unique constraint violations during reorder
    for (const stage of data.stages) {
      await tx.approvalStage.update({
        where: { id: stage.stageId },
        data: { order: -(stage.order) },
      });
    }

    // Then set them to the correct positive values
    for (const stage of data.stages) {
      await tx.approvalStage.update({
        where: { id: stage.stageId },
        data: { order: stage.order },
      });
    }

    // Update the schema JSON to reflect the new order
    const existingSchema = form.schema as unknown as FormDefinition;
    const stageMap = new Map(data.stages.map((s) => [s.stageId, s.order]));

    const updatedStages = existingSchema.stages.map((s) => ({
      ...s,
      order: stageMap.get(s.id) ?? s.order,
    }));
    updatedStages.sort((a, b) => a.order - b.order);

    const updatedDefinition: FormDefinition = {
      fields: existingSchema.fields,
      stages: updatedStages,
    };

    const updated = await tx.form.update({
      where: { id: formId },
      data: {
        schema: toJsonValue(updatedDefinition as unknown as Record<string, unknown>),
        version: { increment: 1 },
      },
      include: formWithStagesInclude,
    });

    await tx.formAuditLog.create({
      data: {
        formId,
        userId,
        action: "UPDATE",
        diff: toJsonValue({ reorder: data.stages as unknown as Record<string, unknown> }),
      },
    });

    return updated;
  });

  logger.info("Form stages reordered", {
    formId,
    companyId,
    userId,
  });

  return {
    id: result.id,
    title: result.title,
    description: result.description,
    status: result.status,
    publicId: result.publicId,
    schema: result.schema as unknown as FormDefinition,
    version: result.version,
    createdAt: result.createdAt,
    updatedAt: result.updatedAt,
    stages: result.approvalStages,
  };
}
