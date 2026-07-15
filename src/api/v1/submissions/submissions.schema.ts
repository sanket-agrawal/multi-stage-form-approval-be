import { z } from "zod";
import { sanitizeString } from "@/shared/utils/sanitize";

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

const sanitizedString = z.string().transform(sanitizeString);

// ---------------------------------------------------------------------------
// POST /api/v1/submissions — Create submission
// ---------------------------------------------------------------------------

export const createSubmissionSchema = z
  .object({
    formId: z.string().min(1, "Form ID is required"),
    data: z
      .record(z.string(), z.unknown())
      .refine((val) => Object.keys(val).length > 0, { message: "Submission data cannot be empty" }),
  })
  .strict();

export type CreateSubmissionInput = z.infer<typeof createSubmissionSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/submissions/:id/approve — Approve stage
// ---------------------------------------------------------------------------

export const approveSubmissionSchema = z
  .object({
    comment: sanitizedString
      .pipe(z.string().max(2000, "Comment cannot exceed 2000 characters"))
      .optional(),
  })
  .strict();

export type ApproveSubmissionInput = z.infer<typeof approveSubmissionSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/submissions/:id/reject — Reject stage
// ---------------------------------------------------------------------------

export const rejectSubmissionSchema = z
  .object({
    comment: sanitizedString.pipe(
      z
        .string()
        .min(1, "Rejection reason is required")
        .max(2000, "Comment cannot exceed 2000 characters"),
    ),
  })
  .strict();

export type RejectSubmissionInput = z.infer<typeof rejectSubmissionSchema>;

// ---------------------------------------------------------------------------
// PATCH /api/v1/submissions/:id/reassign — Reassign approver
// ---------------------------------------------------------------------------

export const reassignApproverSchema = z
  .object({
    stageOrder: z.number().int().positive("Stage order must be a positive integer"),
    newApproverId: z.string().min(1, "New approver ID is required"),
  })
  .strict();

export type ReassignApproverInput = z.infer<typeof reassignApproverSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/submissions — List with filters + pagination
// ---------------------------------------------------------------------------

export const listSubmissionsSchema = z.object({
  page: z.coerce
    .number()
    .int("Page must be an integer")
    .positive("Page must be positive")
    .default(1),
  limit: z.coerce
    .number()
    .int("Limit must be an integer")
    .positive("Limit must be positive")
    .max(100, "Limit cannot exceed 100")
    .default(20),
  status: z
    .enum(["PENDING", "IN_REVIEW", "APPROVED", "REJECTED", "RETURNED", "CANCELLED", "COMPLETED"])
    .optional(),
  formId: z.string().optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
});

export type ListSubmissionsInput = z.infer<typeof listSubmissionsSchema>;
