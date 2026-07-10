import type { Request, Response } from "express";
import { successResponse, paginatedResponse } from "@/shared/utils/apiResponse";
import * as formsService from "./forms.service";
import type {
  CreateFormInput,
  UpdateFormInput,
  ReorderStagesInput,
  PaginationInput,
} from "./forms.schema";

// ---------------------------------------------------------------------------
// POST /api/v1/forms
// ---------------------------------------------------------------------------

/**
 * Create a new form with fields and approval stages.
 */
export async function createForm(req: Request, res: Response): Promise<void> {
  const { companyId, userId } = req.user!;
  const data = req.body as CreateFormInput;

  const form = await formsService.createForm(companyId, userId, data);

  successResponse(res, form, "Form created successfully", 201);
}

// ---------------------------------------------------------------------------
// GET /api/v1/forms
// ---------------------------------------------------------------------------

/**
 * List all forms for the company with pagination.
 */
export async function listForms(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;
  const { page, limit } = req.query as unknown as PaginationInput;

  const { forms, total } = await formsService.listForms(companyId, page, limit);

  paginatedResponse(res, forms, { page, limit, total }, "Forms retrieved successfully");
}

// ---------------------------------------------------------------------------
// GET /api/v1/forms/:id
// ---------------------------------------------------------------------------

/**
 * Get a single form by ID with full schema and stages.
 */
export async function getForm(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;
  const formId = req.params["id"] as string;

  const form = await formsService.getFormById(companyId, formId);

  successResponse(res, form, "Form retrieved successfully");
}

// ---------------------------------------------------------------------------
// PATCH /api/v1/forms/:id
// ---------------------------------------------------------------------------

/**
 * Update an existing form (DRAFT only).
 */
export async function updateForm(req: Request, res: Response): Promise<void> {
  const { companyId, userId } = req.user!;
  const formId = req.params["id"] as string;
  const data = req.body as UpdateFormInput;

  const form = await formsService.updateForm(companyId, formId, userId, data);

  successResponse(res, form, "Form updated successfully");
}

// ---------------------------------------------------------------------------
// DELETE /api/v1/forms/:id
// ---------------------------------------------------------------------------

/**
 * Archive a form (soft delete).
 */
export async function deleteForm(req: Request, res: Response): Promise<void> {
  const { companyId, userId } = req.user!;
  const formId = req.params["id"] as string;

  const result = await formsService.deleteForm(companyId, formId, userId);

  successResponse(res, result, "Form deleted successfully");
}

// ---------------------------------------------------------------------------
// POST /api/v1/forms/:id/publish
// ---------------------------------------------------------------------------

/**
 * Publish a form — freezes the schema and generates a publicId.
 */
export async function publishForm(req: Request, res: Response): Promise<void> {
  const { companyId, userId } = req.user!;
  const formId = req.params["id"] as string;

  const form = await formsService.publishForm(companyId, formId, userId);

  successResponse(res, form, "Form published successfully");
}

// ---------------------------------------------------------------------------
// POST /api/v1/forms/:id/unpublish
// ---------------------------------------------------------------------------

/**
 * Unpublish a form — only if zero active submissions.
 */
export async function unpublishForm(req: Request, res: Response): Promise<void> {
  const { companyId, userId } = req.user!;
  const formId = req.params["id"] as string;

  const form = await formsService.unpublishForm(companyId, formId, userId);

  successResponse(res, form, "Form unpublished successfully");
}

// ---------------------------------------------------------------------------
// PATCH /api/v1/forms/:id/stages/reorder
// ---------------------------------------------------------------------------

/**
 * Reorder approval stages for a form.
 */
export async function reorderStages(req: Request, res: Response): Promise<void> {
  const { companyId, userId } = req.user!;
  const formId = req.params["id"] as string;
  const data = req.body as ReorderStagesInput;

  const form = await formsService.reorderStages(companyId, formId, userId, data);

  successResponse(res, form, "Stages reordered successfully");
}
