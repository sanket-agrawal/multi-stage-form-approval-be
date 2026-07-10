import { Router } from "express";
import { asyncHandler } from "@/shared/utils/asyncHandler";
import { authenticate } from "@/shared/middlewares/authenticate";
import { validateRequest } from "@/shared/middlewares/validateRequest";
import { presignUploadSchema } from "./files.schema";
import * as filesController from "./files.controller";

const router = Router();

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * POST /api/v1/files/presign
 * Protected — any authenticated user
 * Generate a presigned PUT URL for uploading a file to R2/S3.
 */
router.post(
  "/presign",
  authenticate,
  validateRequest(presignUploadSchema),
  asyncHandler(filesController.presignUpload),
);

/**
 * DELETE /api/v1/files/:fileKey
 * Protected — submitter only (enforced in service)
 * Soft delete from DB + hard delete from R2/S3.
 * fileKey is URL-encoded in the URL parameter.
 */
router.delete(
  "/:fileKey",
  authenticate,
  asyncHandler(filesController.deleteFile),
);

export default router;
