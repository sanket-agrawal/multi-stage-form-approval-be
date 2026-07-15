/* global PDFKit */
import PDFDocument from "pdfkit";
import type { Readable } from "stream";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PdfFieldEntry {
  label: string;
  value: string;
}

export interface PdfApprovalEntry {
  stageName: string;
  stageOrder: number;
  approverName: string;
  decision: string;
  comment: string | null;
  timestamp: Date | null;
}

export interface PdfGeneratorInput {
  companyName: string;
  companyLogo?: Buffer | null;
  formName: string;
  submissionDate: Date;
  submitterName: string;
  submitterEmail: string;
  fields: PdfFieldEntry[];
  approvals: PdfApprovalEntry[];
  finalStatus: string;
  finalTimestamp: Date;
  appName: string;
}

// ---------------------------------------------------------------------------
// Color palette
// ---------------------------------------------------------------------------
const COLORS = {
  primary: "#6366f1",
  primaryDark: "#4f46e5",
  textDark: "#1f2937",
  textMedium: "#4b5563",
  textLight: "#6b7280",
  border: "#e5e7eb",
  bgLight: "#f9fafb",
  white: "#ffffff",
  green: "#059669",
  red: "#dc2626",
  yellow: "#d97706",
  blue: "#2563eb",
} as const;

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

/**
 * Generate a production-quality PDF report for a form submission.
 *
 * Uses PDFKit (no puppeteer) for lightweight VPS-friendly generation.
 * Returns a readable stream that can be piped directly to the HTTP response
 * or uploaded to R2.
 */
export function generateSubmissionPdf(input: PdfGeneratorInput): Readable {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 50, bottom: 50, left: 50, right: 50 },
    info: {
      Title: `${input.formName} — Submission Report`,
      Author: input.appName,
      Creator: input.appName,
    },
  });

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  // -----------------------------------------------------------------------
  // Header
  // -----------------------------------------------------------------------
  if (input.companyLogo) {
    try {
      doc.image(input.companyLogo, doc.page.margins.left, 50, {
        width: 60,
        height: 60,
      });
      doc.moveDown(1);
      doc
        .fontSize(22)
        .fillColor(COLORS.textDark)
        .text(input.companyName, doc.page.margins.left + 75, 55, { width: pageWidth - 80 });
      doc.y = Math.max(doc.y, 120);
    } catch {
      // Logo failed to load, just use text
      logger.warn("Failed to render company logo in PDF, using text fallback");
      renderTextHeader(doc, input.companyName, pageWidth);
    }
  } else {
    renderTextHeader(doc, input.companyName, pageWidth);
  }

  // Divider line under header
  const headerY = doc.y + 5;
  doc
    .strokeColor(COLORS.primary)
    .lineWidth(2)
    .moveTo(doc.page.margins.left, headerY)
    .lineTo(doc.page.margins.left + pageWidth, headerY)
    .stroke();

  doc.y = headerY + 20;

  // -----------------------------------------------------------------------
  // Form meta
  // -----------------------------------------------------------------------
  doc.fontSize(18).fillColor(COLORS.primary).text(input.formName, { align: "left" });

  doc.moveDown(0.3);

  doc
    .fontSize(10)
    .fillColor(COLORS.textLight)
    .text(`Submitted on ${formatDate(input.submissionDate)}`, { align: "left" });

  doc.moveDown(0.2);

  doc
    .fontSize(10)
    .fillColor(COLORS.textLight)
    .text(`By: ${input.submitterName} (${input.submitterEmail})`, { align: "left" });

  doc.moveDown(1.2);

  // -----------------------------------------------------------------------
  // Submitted Fields
  // -----------------------------------------------------------------------
  renderSectionTitle(doc, "Submitted Data", pageWidth);
  doc.moveDown(0.5);

  for (const field of input.fields) {
    checkPageBreak(doc, 40);

    doc.fontSize(9).fillColor(COLORS.textLight).text(field.label, { continued: false });

    doc
      .fontSize(11)
      .fillColor(COLORS.textDark)
      .text(field.value || "—", { continued: false });

    doc.moveDown(0.6);
  }

  doc.moveDown(0.8);

  // -----------------------------------------------------------------------
  // Approval Chain
  // -----------------------------------------------------------------------
  renderSectionTitle(doc, "Approval Chain", pageWidth);
  doc.moveDown(0.5);

  for (const approval of input.approvals) {
    checkPageBreak(doc, 60);

    const statusColor = getStatusColor(approval.decision);
    const statusIcon = getStatusIcon(approval.decision);

    doc
      .fontSize(12)
      .fillColor(COLORS.textDark)
      .text(`${statusIcon} Stage ${approval.stageOrder}: ${approval.stageName}`, {
        continued: false,
      });

    doc.fontSize(10).fillColor(statusColor).text(`Decision: ${approval.decision}`, { indent: 15 });

    doc
      .fontSize(10)
      .fillColor(COLORS.textMedium)
      .text(`Approver: ${approval.approverName}`, { indent: 15 });

    if (approval.timestamp) {
      doc
        .fontSize(9)
        .fillColor(COLORS.textLight)
        .text(`Date: ${formatDate(approval.timestamp)}`, { indent: 15 });
    }

    if (approval.comment) {
      doc
        .fontSize(9)
        .fillColor(COLORS.textMedium)
        .text(`Comment: "${approval.comment}"`, { indent: 15 });
    }

    doc.moveDown(0.7);
  }

  doc.moveDown(0.5);

  // -----------------------------------------------------------------------
  // Final Status
  // -----------------------------------------------------------------------
  checkPageBreak(doc, 40);

  const finalStatusColor = getStatusColor(input.finalStatus);
  const dividerY = doc.y;

  doc
    .strokeColor(COLORS.border)
    .lineWidth(1)
    .moveTo(doc.page.margins.left, dividerY)
    .lineTo(doc.page.margins.left + pageWidth, dividerY)
    .stroke();

  doc.y = dividerY + 12;

  doc
    .fontSize(13)
    .fillColor(finalStatusColor)
    .text(`Final Status: ${input.finalStatus}`, { align: "center" });

  doc
    .fontSize(9)
    .fillColor(COLORS.textLight)
    .text(`as of ${formatDate(input.finalTimestamp)}`, { align: "center" });

  // -----------------------------------------------------------------------
  // Footer
  // -----------------------------------------------------------------------
  const footerText = `Generated by ${input.appName} on ${formatDate(new Date())}`;

  // Register footer on every page
  doc.on("pageAdded", () => {
    renderFooter(doc, footerText);
  });

  // Render footer on current (possibly only) page
  renderFooter(doc, footerText);

  doc.end();

  logger.info("PDF generated for submission", {
    formName: input.formName,
    fieldCount: input.fields.length,
    approvalCount: input.approvals.length,
  });

  return doc as unknown as Readable;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderTextHeader(doc: PDFKit.PDFDocument, companyName: string, _pageWidth: number): void {
  doc.fontSize(22).fillColor(COLORS.textDark).text(companyName, { align: "left" });
  doc.moveDown(0.3);
}

function renderSectionTitle(doc: PDFKit.PDFDocument, title: string, pageWidth: number): void {
  const sectionY = doc.y;

  doc.rect(doc.page.margins.left, sectionY, pageWidth, 28).fill(COLORS.bgLight);

  doc.y = sectionY + 7;

  doc
    .fontSize(13)
    .fillColor(COLORS.primaryDark)
    .text(title, doc.page.margins.left + 10, doc.y, { continued: false });

  doc.y = sectionY + 35;
}

function renderFooter(doc: PDFKit.PDFDocument, text: string): void {
  doc
    .fontSize(8)
    .fillColor(COLORS.textLight)
    .text(text, doc.page.margins.left, doc.page.height - 40, {
      align: "center",
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
    });
}

function checkPageBreak(doc: PDFKit.PDFDocument, requiredSpace: number): void {
  const bottomMargin = doc.page.height - doc.page.margins.bottom - 50; // reserve for footer
  if (doc.y + requiredSpace > bottomMargin) {
    doc.addPage();
    doc.y = doc.page.margins.top;
  }
}

function getStatusColor(status: string): string {
  switch (status.toUpperCase()) {
    case "APPROVED":
    case "COMPLETED":
      return COLORS.green;
    case "REJECTED":
      return COLORS.red;
    case "PENDING":
    case "WAITING":
    case "IN_REVIEW":
      return COLORS.yellow;
    default:
      return COLORS.blue;
  }
}

function getStatusIcon(status: string): string {
  switch (status.toUpperCase()) {
    case "APPROVED":
      return "✓";
    case "REJECTED":
      return "✗";
    case "PENDING":
    case "WAITING":
      return "⏳";
    default:
      return "•";
  }
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
