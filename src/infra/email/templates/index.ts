// ---------------------------------------------------------------------------
// Email Templates Barrel Export + Factory
// ---------------------------------------------------------------------------

import { generateStagePendingEmail, type StagePendingEmailData } from "./stagePending";
import { generateStageApprovedEmail, type StageApprovedEmailData } from "./stageApproved";
import { generateStageRejectedEmail, type StageRejectedEmailData } from "./stageRejected";
import {
  generateSubmissionCompletedEmail,
  type SubmissionCompletedEmailData,
} from "./submissionCompleted";
import { generateInviteEmail } from "./invite";
import type { NotificationType } from "@/infra/notifications/notificationQueue";

// Re-exports
export { generateStagePendingEmail, type StagePendingEmailData } from "./stagePending";
export { generateStageApprovedEmail, type StageApprovedEmailData } from "./stageApproved";
export { generateStageRejectedEmail, type StageRejectedEmailData } from "./stageRejected";
export {
  generateSubmissionCompletedEmail,
  type SubmissionCompletedEmailData,
} from "./submissionCompleted";
export { generateInviteEmail, type InviteEmailData } from "./invite";

// ---------------------------------------------------------------------------
// Template data — union of all notification template data
// ---------------------------------------------------------------------------

interface NotificationTemplateData {
  formTitle: string;
  stageName?: string;
  submitterName?: string;
  approverName?: string;
  comment?: string;
  submissionId: string;
  frontendUrl: string;
}

interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

/**
 * Resolve the correct email template based on notification type.
 * Returns `{ subject, html, text }` ready for sending.
 */
export function getTemplateForType(
  type: NotificationType,
  data: NotificationTemplateData,
): EmailContent {
  switch (type) {
    case "STAGE_PENDING":
      return generateStagePendingEmail({
        formTitle: data.formTitle,
        stageName: data.stageName ?? "Unknown",
        submitterName: data.submitterName ?? "Someone",
        submissionId: data.submissionId,
        frontendUrl: data.frontendUrl,
      } satisfies StagePendingEmailData);

    case "STAGE_APPROVED":
      return generateStageApprovedEmail({
        formTitle: data.formTitle,
        stageName: data.stageName ?? "Unknown",
        approverName: data.approverName ?? "An approver",
        comment: data.comment,
        submissionId: data.submissionId,
        frontendUrl: data.frontendUrl,
      } satisfies StageApprovedEmailData);

    case "STAGE_REJECTED":
      return generateStageRejectedEmail({
        formTitle: data.formTitle,
        stageName: data.stageName ?? "Unknown",
        approverName: data.approverName ?? "An approver",
        comment: data.comment ?? "No reason provided",
        submissionId: data.submissionId,
        frontendUrl: data.frontendUrl,
      } satisfies StageRejectedEmailData);

    case "SUBMISSION_COMPLETED":
      return generateSubmissionCompletedEmail({
        formTitle: data.formTitle,
        submissionId: data.submissionId,
        frontendUrl: data.frontendUrl,
      } satisfies SubmissionCompletedEmailData);

    case "SUBMISSION_CANCELLED":
      // Reuse a simple pending-like template with cancel language
      return {
        subject: `Cancelled: "${data.formTitle}" — Submission cancelled`,
        html: buildSimpleHtml(
          "Submission Cancelled",
          `<p>A submission for <strong>${data.formTitle}</strong> has been cancelled by the submitter.</p>`,
          data.submissionId,
          data.frontendUrl,
        ),
        text: `A submission for "${data.formTitle}" has been cancelled by the submitter.\n\nView: ${data.frontendUrl}/submissions/${data.submissionId}`,
      };

    case "REMINDER":
      return generateStagePendingEmail({
        formTitle: data.formTitle,
        stageName: data.stageName ?? "Unknown",
        submitterName: data.submitterName ?? "Someone",
        submissionId: data.submissionId,
        frontendUrl: data.frontendUrl,
      } satisfies StagePendingEmailData);

    case "STALLED":
      return {
        subject: `⚠️ Stalled: "${data.formTitle}" — Submission requires attention`,
        html: buildSimpleHtml(
          "Submission Stalled",
          `<p>A submission for <strong>${data.formTitle}</strong> has been stalled after multiple reminder attempts.</p>
           <p>Stage <strong>${data.stageName ?? "Unknown"}</strong> has not been acted upon. Please take action or reassign the approver.</p>`,
          data.submissionId,
          data.frontendUrl,
        ),
        text: `Stalled: A submission for "${data.formTitle}" at stage "${data.stageName ?? "Unknown"}" has been stalled after multiple reminders.\n\nView: ${data.frontendUrl}/submissions/${data.submissionId}`,
      };

    default: {
      // Exhaustive check — should never happen
      const _exhaustive: never = type;
      throw new Error(`Unknown notification type: ${String(_exhaustive)}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Simple HTML builder for less common templates
// ---------------------------------------------------------------------------

function buildSimpleHtml(
  heading: string,
  body: string,
  submissionId: string,
  frontendUrl: string,
): string {
  const actionUrl = `${frontendUrl}/submissions/${submissionId}`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;">
    <tr><td align="center" style="padding:40px 20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px rgba(0,0,0,0.07);">
        <tr><td style="background:linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%);padding:32px 40px;text-align:center;">
          <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;">${heading}</h1>
        </td></tr>
        <tr><td style="padding:40px;color:#374151;font-size:16px;line-height:1.6;">
          ${body}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;">
            <tr><td align="center">
              <a href="${actionUrl}" style="display:inline-block;padding:14px 40px;background:linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%);color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;border-radius:8px;" target="_blank">View Submission</a>
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="background-color:#f9fafb;padding:20px 40px;border-top:1px solid #e5e7eb;">
          <p style="margin:0;color:#9ca3af;font-size:12px;text-align:center;">This is an automated notification from FormFlow.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// Suppress unused import warning — InviteEmailData re-exported above
void generateInviteEmail;
