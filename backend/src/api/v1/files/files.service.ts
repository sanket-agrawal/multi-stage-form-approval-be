import { createId } from "@paralleldrive/cuid2";
import { PutObjectCommand, type PutObjectCommandInput } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { prisma } from "@/infra/prisma";
import { deleteFile as deleteFromS3, getS3Client, getBucket, getPublicUrl } from "@/infra/storage";
import { logger } from "@/shared/utils/logger";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "@/shared/middlewares/AppError";
import type { PresignUploadInput } from "./files.schema";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Presigned URL expiry in seconds (15 minutes) */
const PRESIGN_EXPIRY_SECONDS = 15 * 60;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PresignResult {
  uploadUrl: string;
  fileKey: string;
  publicUrl: string;
}

interface FileRecord {
  id: string;
  fileName: string;
  fileKey: string;
  fileSize: number;
  mimeType: string;
  fieldId: string | null;
  createdAt: Date;
}

// ---------------------------------------------------------------------------
// Service: Generate Presigned Upload URL
// ---------------------------------------------------------------------------

export async function generatePresignedUpload(
  userId: string,
  companyId: string,
  input: PresignUploadInput,
): Promise<PresignResult> {
  // Verify the submission exists and belongs to the user's company
  const submission = await prisma.submission.findFirst({
    where: { id: input.submissionId, companyId },
    select: { id: true, submitterId: true, status: true },
  });

  if (!submission) {
    throw new NotFoundError("Submission not found");
  }

  // Only submitter can upload files to their submission
  if (submission.submitterId !== userId) {
    throw new ForbiddenError("Only the submitter can upload files to this submission");
  }

  // Don't allow uploads to completed/rejected/cancelled submissions
  if (!["PENDING", "IN_REVIEW"].includes(submission.status)) {
    throw new BadRequestError(
      `Cannot upload files: submission status is ${submission.status}`,
    );
  }

  // Generate unique file key
  const extension = extractExtension(input.fileName);
  const uniqueId = createId();
  const fileKey = `${companyId}/${input.submissionId}/${input.fieldId}/${uniqueId}.${extension}`;

  // Generate presigned PUT URL
  const s3Client = getS3Client();
  const bucket = getBucket();

  const putParams: PutObjectCommandInput = {
    Bucket: bucket,
    Key: fileKey,
    ContentType: input.fileType,
    ContentLength: input.fileSize,
  };

  const uploadUrl = await getSignedUrl(
    s3Client,
    new PutObjectCommand(putParams),
    { expiresIn: PRESIGN_EXPIRY_SECONDS },
  );

  // Create attachment record in DB
  await prisma.attachment.create({
    data: {
      fileName: input.fileName,
      fileKey,
      fileSize: input.fileSize,
      mimeType: input.fileType,
      fieldId: input.fieldId,
      submissionId: input.submissionId,
    },
  });

  const publicUrl = `${getPublicUrl()}/${fileKey}`;

  logger.info("Presigned upload URL generated", {
    fileKey,
    submissionId: input.submissionId,
    userId,
  });

  return { uploadUrl, fileKey, publicUrl };
}

// ---------------------------------------------------------------------------
// Service: Delete File
// ---------------------------------------------------------------------------

export async function deleteFileByKey(
  fileKey: string,
  userId: string,
  companyId: string,
): Promise<FileRecord> {
  // Find the attachment
  const attachment = await prisma.attachment.findUnique({
    where: { fileKey },
    include: {
      submission: {
        select: { submitterId: true, companyId: true },
      },
    },
  });

  if (!attachment || attachment.isDeleted) {
    throw new NotFoundError("File not found");
  }

  // Verify ownership: must be in the same company
  if (attachment.submission.companyId !== companyId) {
    throw new ForbiddenError("You do not have access to this file");
  }

  // Only submitter can delete their own files
  if (attachment.submission.submitterId !== userId) {
    throw new ForbiddenError("Only the submitter can delete this file");
  }

  // Soft delete in DB
  await prisma.attachment.update({
    where: { fileKey },
    data: { isDeleted: true },
  });

  // Hard delete from R2/S3
  try {
    await deleteFromS3(fileKey);
  } catch (error) {
    // Log but don't fail — soft delete already succeeded
    logger.error("Failed to hard-delete file from R2", {
      fileKey,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  logger.info("File deleted", { fileKey, userId });

  return {
    id: attachment.id,
    fileName: attachment.fileName,
    fileKey: attachment.fileKey,
    fileSize: attachment.fileSize,
    mimeType: attachment.mimeType,
    fieldId: attachment.fieldId,
    createdAt: attachment.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractExtension(fileName: string): string {
  const parts = fileName.split(".");
  if (parts.length < 2) return "bin";
  return parts[parts.length - 1]!.toLowerCase();
}
