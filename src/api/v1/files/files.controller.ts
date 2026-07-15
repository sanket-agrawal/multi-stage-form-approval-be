import type { Request, Response } from "express";
import { successResponse } from "@/shared/utils/apiResponse";
import * as filesService from "./files.service";
import type { PresignUploadInput } from "./files.schema";

// ---------------------------------------------------------------------------
// POST /api/v1/files/presign
// ---------------------------------------------------------------------------

/**
 * Generate a presigned PUT URL for uploading a file to R2/S3.
 */
export async function presignUpload(req: Request, res: Response): Promise<void> {
  const { userId, companyId } = req.user!;
  const data = req.body as PresignUploadInput;

  const result = await filesService.generatePresignedUpload(userId, companyId, data);

  successResponse(res, result, "Presigned upload URL generated", 201);
}

// ---------------------------------------------------------------------------
// DELETE /api/v1/files/:fileKey
// ---------------------------------------------------------------------------

/**
 * Soft delete a file from the DB and hard delete from R2/S3.
 * The fileKey is passed as a URL parameter (URL-encoded).
 */
export async function deleteFile(req: Request, res: Response): Promise<void> {
  const { userId, companyId } = req.user!;
  const fileKey = decodeURIComponent(req.params["fileKey"] as string);

  const result = await filesService.deleteFileByKey(fileKey, userId, companyId);

  successResponse(res, result, "File deleted successfully");
}
