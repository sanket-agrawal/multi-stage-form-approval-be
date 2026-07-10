import { z } from "zod";
import { sanitizeString } from "@/shared/utils/sanitize";

// ---------------------------------------------------------------------------
// Shared refinements
// ---------------------------------------------------------------------------

const sanitizedString = z.string().transform(sanitizeString);

// ---------------------------------------------------------------------------
// Field type system
// ---------------------------------------------------------------------------

const fieldTypeSchema = z.enum([
  "text",
  "textarea",
  "number",
  "email",
  "date",
  "dropdown",
  "file",
]);

const fileConfigSchema = z
  .object({
    maxSizeMB: z
      .number()
      .positive("maxSizeMB must be positive")
      .max(10, "maxSizeMB cannot exceed 10"),
    allowedTypes: z
      .array(z.string().min(1).max(20))
      .min(1, "At least one allowed type is required")
      .max(20, "Maximum 20 allowed types"),
  })
  .strict();

const formFieldInputSchema = z
  .object({
    label: sanitizedString.pipe(
      z.string().min(1, "Label is required").max(100, "Label cannot exceed 100 characters"),
    ),
    type: fieldTypeSchema,
    required: z.boolean(),
    placeholder: sanitizedString
      .pipe(z.string().max(200, "Placeholder cannot exceed 200 characters"))
      .optional(),
    helpText: sanitizedString
      .pipe(z.string().max(500, "Help text cannot exceed 500 characters"))
      .optional(),
    options: z
      .array(sanitizedString.pipe(z.string().min(1).max(200)))
      .min(2, "Dropdown fields require at least 2 options")
      .max(20, "Dropdown fields cannot have more than 20 options")
      .optional(),
    fileConfig: fileConfigSchema.optional(),
    order: z.number().int().positive("Order must be a positive integer"),
  })
  .strict()
  .superRefine((field, ctx) => {
    // Dropdown fields must have options
    if (field.type === "dropdown") {
      if (!field.options || field.options.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Dropdown fields must have at least 2 options",
          path: ["options"],
        });
      }
    }

    // File fields must have fileConfig
    if (field.type === "file") {
      if (!field.fileConfig) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "File fields must include fileConfig",
          path: ["fileConfig"],
        });
      }
    }

    // Non-dropdown fields should not have options
    if (field.type !== "dropdown" && field.options !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Only dropdown fields can have options",
        path: ["options"],
      });
    }

    // Non-file fields should not have fileConfig
    if (field.type !== "file" && field.fileConfig !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Only file fields can have fileConfig",
        path: ["fileConfig"],
      });
    }
  });

// ---------------------------------------------------------------------------
// Stage config
// ---------------------------------------------------------------------------

const stageInputSchema = z
  .object({
    name: sanitizedString.pipe(
      z.string().min(1, "Stage name is required").max(100, "Stage name cannot exceed 100 characters"),
    ),
    order: z.number().int().positive("Order must be a positive integer"),
    approverId: z.string().min(1, "Approver ID is required"),
  })
  .strict();

// ---------------------------------------------------------------------------
// CREATE form
// ---------------------------------------------------------------------------

export const createFormSchema = z
  .object({
    title: sanitizedString.pipe(
      z.string().min(1, "Title is required").max(255, "Title cannot exceed 255 characters"),
    ),
    description: sanitizedString
      .pipe(z.string().max(2000, "Description cannot exceed 2000 characters"))
      .optional(),
    fields: z
      .array(formFieldInputSchema)
      .min(1, "At least one field is required")
      .max(100, "Maximum 100 fields per form"),
    stages: z
      .array(stageInputSchema)
      .min(1, "At least one approval stage is required")
      .max(20, "Maximum 20 stages per form"),
  })
  .strict()
  .superRefine((data, ctx) => {
    // Validate field orders are sequential (1, 2, 3, ...)
    const fieldOrders = data.fields.map((f) => f.order).sort((a, b) => a - b);
    for (let i = 0; i < fieldOrders.length; i++) {
      if (fieldOrders[i] !== i + 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Field orders must be sequential starting from 1. Expected ${i + 1}, got ${fieldOrders[i]}`,
          path: ["fields"],
        });
        break;
      }
    }

    // Validate stage orders are sequential (1, 2, 3, ...)
    const stageOrders = data.stages.map((s) => s.order).sort((a, b) => a - b);
    for (let i = 0; i < stageOrders.length; i++) {
      if (stageOrders[i] !== i + 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Stage orders must be sequential with no gaps. Expected ${i + 1}, got ${stageOrders[i]}`,
          path: ["stages"],
        });
        break;
      }
    }
  });

export type CreateFormInput = z.infer<typeof createFormSchema>;

// ---------------------------------------------------------------------------
// UPDATE form
// ---------------------------------------------------------------------------

export const updateFormSchema = z
  .object({
    title: sanitizedString
      .pipe(z.string().min(1, "Title is required").max(255))
      .optional(),
    description: sanitizedString
      .pipe(z.string().max(2000))
      .nullable()
      .optional(),
    fields: z
      .array(formFieldInputSchema)
      .min(1, "At least one field is required")
      .max(100, "Maximum 100 fields per form")
      .optional(),
    stages: z
      .array(stageInputSchema)
      .min(1, "At least one approval stage is required")
      .max(20, "Maximum 20 stages per form")
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.title !== undefined ||
      data.description !== undefined ||
      data.fields !== undefined ||
      data.stages !== undefined,
    { message: "At least one field must be provided for update" },
  )
  .superRefine((data, ctx) => {
    // Validate field orders if fields are provided
    if (data.fields) {
      const fieldOrders = data.fields.map((f) => f.order).sort((a, b) => a - b);
      for (let i = 0; i < fieldOrders.length; i++) {
        if (fieldOrders[i] !== i + 1) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Field orders must be sequential starting from 1. Expected ${i + 1}, got ${fieldOrders[i]}`,
            path: ["fields"],
          });
          break;
        }
      }
    }

    // Validate stage orders if stages are provided
    if (data.stages) {
      const stageOrders = data.stages.map((s) => s.order).sort((a, b) => a - b);
      for (let i = 0; i < stageOrders.length; i++) {
        if (stageOrders[i] !== i + 1) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Stage orders must be sequential with no gaps. Expected ${i + 1}, got ${stageOrders[i]}`,
            path: ["stages"],
          });
          break;
        }
      }
    }
  });

export type UpdateFormInput = z.infer<typeof updateFormSchema>;

// ---------------------------------------------------------------------------
// REORDER stages
// ---------------------------------------------------------------------------

export const reorderStagesSchema = z
  .object({
    stages: z
      .array(
        z
          .object({
            stageId: z.string().min(1, "Stage ID is required"),
            order: z.number().int().positive("Order must be a positive integer"),
          })
          .strict(),
      )
      .min(1, "At least one stage reorder entry is required")
      .max(20, "Maximum 20 stages"),
  })
  .strict()
  .superRefine((data, ctx) => {
    // Validate orders are sequential
    const orders = data.stages.map((s) => s.order).sort((a, b) => a - b);
    for (let i = 0; i < orders.length; i++) {
      if (orders[i] !== i + 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Stage orders must be sequential with no gaps. Expected ${i + 1}, got ${orders[i]}`,
          path: ["stages"],
        });
        break;
      }
    }

    // Validate no duplicate stageIds
    const ids = new Set(data.stages.map((s) => s.stageId));
    if (ids.size !== data.stages.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate stage IDs are not allowed",
        path: ["stages"],
      });
    }
  });

export type ReorderStagesInput = z.infer<typeof reorderStagesSchema>;

// ---------------------------------------------------------------------------
// Pagination (reusable)
// ---------------------------------------------------------------------------

export const paginationSchema = z.object({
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
});

export type PaginationInput = z.infer<typeof paginationSchema>;
