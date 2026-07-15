import type { Readable } from "stream";
import { prisma } from "@/infra/prisma";
import { getS3Client, getBucket, deleteFile } from "@/infra/storage";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import {
  generateSubmissionPdf,
  type PdfFieldEntry,
  type PdfApprovalEntry,
} from "@/shared/utils/pdfGenerator";
import { ForbiddenError, NotFoundError } from "@/shared/middlewares/AppError";
import { logger } from "@/shared/utils/logger";
import type { FormDefinition } from "@/shared/types/formSchema";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Cache expiry in milliseconds (1 hour) */
const PDF_CACHE_TTL_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PdfResult {
  stream: Readable;
  fileName: string;
}

// ---------------------------------------------------------------------------
// Service: Export submission as PDF
// ---------------------------------------------------------------------------

/**
 * Generate (or serve cached) PDF export for a submission.
 *
 * 1. Checks R2 cache for a previously generated PDF
 * 2. If cached and < 1 hour old, streams from R2
 * 3. Otherwise generates via PDFKit, uploads to R2, returns stream
 */
export async function exportSubmissionPdf(
  submissionId: string,
  userId: string,
  companyId: string,
  userRole: string,
): Promise<PdfResult> {
  // 1. Fetch full submission data
  const submission = await prisma.submission.findFirst({
    where: { id: submissionId, companyId },
    include: {
      form: {
        select: { id: true, title: true, description: true },
      },
      submitter: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
      approvals: {
        orderBy: { stageOrder: "asc" },
        include: {
          approver: {
            select: { id: true, firstName: true, lastName: true },
          },
        },
      },
    },
  });

  if (!submission) {
    throw new NotFoundError("Submission not found");
  }

  // 2. Authorization: submitter, approver in chain, or admin
  const isSubmitter = submission.submitterId === userId;
  const isApprover = submission.approvals.some((a) => a.approverId === userId);
  const isAdmin = userRole === "ADMIN" || userRole === "SUPER_ADMIN";

  if (!isSubmitter && !isApprover && !isAdmin) {
    throw new ForbiddenError("You do not have access to export this submission");
  }

  // 3. Check R2 cache
  const cacheKey = `exports/${submissionId}/report.pdf`;

  try {
    const cached = await getCachedPdf(cacheKey);
    if (cached) {
      logger.info("Serving cached PDF from R2", { submissionId, cacheKey });
      return {
        stream: cached,
        fileName: `submission-${submissionId}.pdf`,
      };
    }
  } catch {
    // Cache miss or error — proceed to generate
    logger.debug("PDF cache miss, generating fresh", { submissionId });
  }

  // 4. Fetch company info
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true, logo: true },
  });

  // 5. Build PDF data
  const formSnapshot = submission.formSnapshot as unknown as FormDefinition;
  const submissionData = submission.data as Record<string, unknown>;

  const fields: PdfFieldEntry[] = formSnapshot.fields.map((field) => ({
    label: field.label,
    value: formatFieldValue(submissionData[field.id]),
  }));

  const approvals: PdfApprovalEntry[] = submission.approvals.map((a) => ({
    stageName: a.stageName,
    stageOrder: a.stageOrder,
    approverName: `${a.approver.firstName} ${a.approver.lastName}`,
    decision: a.status,
    comment: a.comment,
    timestamp: a.actedAt,
  }));

  const appName = process.env["APP_NAME"] ?? "FormFlow";

  const pdfStream = generateSubmissionPdf({
    companyName: company?.name ?? "Unknown Company",
    companyLogo: null, // Logo as buffer would require downloading from R2, skip for perf
    formName: submission.form.title,
    submissionDate: submission.createdAt,
    submitterName: `${submission.submitter.firstName} ${submission.submitter.lastName}`,
    submitterEmail: submission.submitter.email,
    fields,
    approvals,
    finalStatus: submission.status,
    finalTimestamp: submission.updatedAt,
    appName,
  });

  // 6. Collect stream into buffer for R2 upload
  const chunks: Buffer[] = [];
  for await (const chunk of pdfStream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const pdfBuffer = Buffer.concat(chunks);

  // 7. Upload to R2 cache (best effort)
  try {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: getBucket(),
        Key: cacheKey,
        Body: pdfBuffer,
        ContentType: "application/pdf",
        Metadata: {
          generatedAt: new Date().toISOString(),
        },
      }),
    );
    logger.info("PDF cached to R2", { cacheKey, size: pdfBuffer.length });
  } catch (error) {
    logger.warn("Failed to cache PDF to R2 — serving directly", {
      cacheKey,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  // 8. Return a readable stream from the buffer
  const { Readable: ReadableStream } = await import("stream");
  const resultStream = new ReadableStream({
    read() {
      this.push(pdfBuffer);
      this.push(null);
    },
  });

  return {
    stream: resultStream,
    fileName: `submission-${submissionId}.pdf`,
  };
}

// ---------------------------------------------------------------------------
// Cache helpers
// ---------------------------------------------------------------------------

/**
 * Check if a cached PDF exists in R2 and is still within the TTL.
 * Returns a readable stream if valid cache exists, null otherwise.
 */
async function getCachedPdf(cacheKey: string): Promise<Readable | null> {
  const s3 = getS3Client();
  const bucket = getBucket();

  // Check if the object exists and when it was created
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: cacheKey }));

    const generatedAt = head.Metadata?.["generatedat"];
    if (generatedAt) {
      const age = Date.now() - new Date(generatedAt).getTime();
      if (age > PDF_CACHE_TTL_MS) {
        // Cache expired — delete and regenerate
        await deleteFile(cacheKey).catch(() => {
          /* best effort */
        });
        return null;
      }
    }

    // Fetch the cached PDF
    const getResult = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: cacheKey }));

    return (getResult.Body as Readable) ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatFieldValue(value: unknown): string {
  if (value === undefined || value === null) {
    return "—";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number") {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (value instanceof Date) {
    return value.toLocaleDateString();
  }
  if (Array.isArray(value)) {
    return value.join(", ");
  }
  return JSON.stringify(value);
}
