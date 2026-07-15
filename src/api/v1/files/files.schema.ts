import { z } from "zod";

// ---------------------------------------------------------------------------
// POST /api/v1/files/presign — Request a presigned upload URL
// ---------------------------------------------------------------------------

const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
] as const;

/** Maximum file size: 10 MB */
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export const presignUploadSchema = z
  .object({
    fileName: z.string().min(1, "File name is required").max(255, "File name too long"),
    fileType: z
      .string()
      .min(1, "File type is required")
      .refine(
        (val): val is (typeof ALLOWED_MIME_TYPES)[number] =>
          (ALLOWED_MIME_TYPES as readonly string[]).includes(val),
        {
          message: `File type must be one of: ${ALLOWED_MIME_TYPES.join(", ")}`,
        },
      ),
    fileSize: z
      .number()
      .int("File size must be an integer")
      .positive("File size must be positive")
      .max(
        MAX_FILE_SIZE_BYTES,
        `File size cannot exceed ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB`,
      ),
    submissionId: z.string().min(1, "Submission ID is required"),
    fieldId: z.string().min(1, "Field ID is required"),
  })
  .strict();

export type PresignUploadInput = z.infer<typeof presignUploadSchema>;

// ---------------------------------------------------------------------------
// DELETE /api/v1/files/:fileKey — Delete a file
// ---------------------------------------------------------------------------

// fileKey comes from URL params, no body needed

export { ALLOWED_MIME_TYPES, MAX_FILE_SIZE_BYTES };
