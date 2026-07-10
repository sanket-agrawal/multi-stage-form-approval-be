import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  type PutObjectCommandInput,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Readable } from "stream";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// S3 Client singleton (compatible with Cloudflare R2)
// ---------------------------------------------------------------------------
let s3Client: S3Client | null = null;

export function getS3Client(): S3Client {
  if (s3Client) {
    return s3Client;
  }

  const region = process.env["S3_REGION"] ?? "auto";
  const accessKeyId = process.env["S3_ACCESS_KEY"];
  const secretAccessKey = process.env["S3_SECRET_KEY"];
  const endpoint = process.env["S3_ENDPOINT"]; // e.g. https://<accountId>.r2.cloudflarestorage.com

  if (!accessKeyId || !secretAccessKey) {
    logger.warn("S3 storage not configured — S3_ACCESS_KEY or S3_SECRET_KEY missing");
  }

  s3Client = new S3Client({
    region,
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    ...(accessKeyId && secretAccessKey
      ? { credentials: { accessKeyId, secretAccessKey } }
      : {}),
  });

  logger.info("✅ S3 client initialized", {
    region,
    endpoint: endpoint ?? "default (AWS)",
  });
  return s3Client;
}

export const getBucket = (): string =>
  process.env["S3_BUCKET"] ?? "form-approval-uploads";

export const getPublicUrl = (): string =>
  process.env["S3_PUBLIC_URL"] ?? `https://${getBucket()}.s3.amazonaws.com`;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface UploadFileOptions {
  key: string;
  body: Buffer | Readable | string;
  contentType: string;
  metadata?: Record<string, string>;
}

/**
 * Upload a file to S3 / R2.
 */
export async function uploadFile(options: UploadFileOptions): Promise<string> {
  const params: PutObjectCommandInput = {
    Bucket: getBucket(),
    Key: options.key,
    Body: options.body,
    ContentType: options.contentType,
    Metadata: options.metadata,
  };

  await getS3Client().send(new PutObjectCommand(params));
  logger.info("File uploaded to S3", { key: options.key });

  return options.key;
}

/**
 * Generate a presigned URL for downloading a file.
 */
export async function getPresignedUrl(key: string, expiresIn = 3600): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: getBucket(),
    Key: key,
  });

  const url = await getSignedUrl(getS3Client(), command, { expiresIn });
  return url;
}

/**
 * Delete a file from S3 / R2.
 */
export async function deleteFile(key: string): Promise<void> {
  await getS3Client().send(
    new DeleteObjectCommand({
      Bucket: getBucket(),
      Key: key,
    }),
  );
  logger.info("File deleted from S3", { key });
}
