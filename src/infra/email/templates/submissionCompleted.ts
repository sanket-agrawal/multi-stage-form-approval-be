// ---------------------------------------------------------------------------
// Submission Completed Email Template
// ---------------------------------------------------------------------------

export interface SubmissionCompletedEmailData {
  formTitle: string;
  submissionId: string;
  frontendUrl: string;
}

interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

/**
 * Generate an email notifying the submitter that their submission is fully approved.
 */
export function generateSubmissionCompletedEmail(data: SubmissionCompletedEmailData): EmailContent {
  const { formTitle, submissionId, frontendUrl } = data;
  const actionUrl = `${frontendUrl}/submissions/${submissionId}`;

  const subject = `Completed: "${formTitle}" — All stages approved`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;">
    <tr>
      <td align="center" style="padding:40px 20px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px rgba(0,0,0,0.07);">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#059669 0%,#10b981 100%);padding:32px 40px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;letter-spacing:-0.5px;">
                🎉 Submission Completed
              </h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:40px;">
              <p style="margin:0 0 20px;color:#374151;font-size:16px;line-height:1.6;">
                Hi there,
              </p>
              <p style="margin:0 0 20px;color:#374151;font-size:16px;line-height:1.6;">
                Congratulations! Your submission for <strong>${formTitle}</strong> has been fully approved through all stages.
              </p>

              <!-- Success badge -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
                <tr>
                  <td style="background-color:#ecfdf5;border-left:4px solid #10b981;padding:16px 20px;border-radius:0 8px 8px 0;">
                    <p style="margin:0;color:#065f46;font-size:14px;line-height:1.5;">
                      ✓ All approval stages have been completed successfully. No further action is required.
                    </p>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <a href="${actionUrl}"
                       style="display:inline-block;padding:14px 40px;background:linear-gradient(135deg,#059669 0%,#10b981 100%);color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;border-radius:8px;letter-spacing:0.3px;"
                       target="_blank">
                      View Submission
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:32px 0 0;color:#9ca3af;font-size:13px;line-height:1.5;">
                If the button doesn't work, copy and paste this URL into your browser:
              </p>
              <p style="margin:4px 0 0;word-break:break-all;">
                <a href="${actionUrl}" style="color:#059669;font-size:13px;text-decoration:underline;">${actionUrl}</a>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f9fafb;padding:24px 40px;border-top:1px solid #e5e7eb;">
              <p style="margin:0;color:#9ca3af;font-size:12px;text-align:center;line-height:1.5;">
                This is an automated notification from FormFlow.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `Submission Completed

Congratulations! Your submission for "${formTitle}" has been fully approved through all stages.

All approval stages have been completed successfully. No further action is required.

View submission: ${actionUrl}

This is an automated notification from FormFlow.`;

  return { subject, html, text };
}
