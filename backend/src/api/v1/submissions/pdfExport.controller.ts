import type { Request, Response } from "express";
import * as pdfExportService from "./pdfExport.service";

// ---------------------------------------------------------------------------
// GET /api/v1/submissions/:id/export/pdf
// ---------------------------------------------------------------------------

/**
 * Export a submission as a downloadable PDF.
 *
 * Generates (or serves cached) a PDF containing:
 * - Company name + form title
 * - Submitter info
 * - All submitted field values
 * - Full approval chain with decisions and comments
 * - Final status
 *
 * Streams the PDF directly as an attachment.
 */
export async function exportPdf(req: Request, res: Response): Promise<void> {
  const { userId, companyId, role } = req.user!;
  const submissionId = req.params["id"] as string;

  const { stream, fileName } = await pdfExportService.exportSubmissionPdf(
    submissionId,
    userId,
    companyId,
    role,
  );

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);

  stream.pipe(res);
}
