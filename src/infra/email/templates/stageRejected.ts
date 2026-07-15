// ---------------------------------------------------------------------------
// Stage Rejected Email Template
// ---------------------------------------------------------------------------

export interface StageRejectedEmailData {
  formTitle: string;
  stageName: string;
  approverName: string;
  comment: string;
  submissionId: string;
  frontendUrl: string;
}

interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

/**
 * Generate an email notifying the submitter that a stage has been rejected.
 */
export function generateStageRejectedEmail(data: StageRejectedEmailData): EmailContent {
  const { formTitle, stageName, approverName, comment, submissionId, frontendUrl } = data;
  const actionUrl = `${frontendUrl}/submissions/${submissionId}`;

  const subject = `Rejected: "${formTitle}" — Stage "${stageName}" rejected`;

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
            <td style="background:linear-gradient(135deg,#dc2626 0%,#ef4444 100%);padding:32px 40px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;letter-spacing:-0.5px;">
                ✗ Stage Rejected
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
                Your submission for <strong>${formTitle}</strong> has been rejected at stage <strong>${stageName}</strong>.
              </p>
              <p style="margin:0 0 20px;color:#374151;font-size:16px;line-height:1.6;">
                Rejected by: <strong>${approverName}</strong>
              </p>

              <!-- Rejection reason -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
                <tr>
                  <td style="background-color:#fef2f2;border-left:4px solid #ef4444;padding:16px 20px;border-radius:0 8px 8px 0;">
                    <p style="margin:0;color:#991b1b;font-size:14px;font-weight:600;">Reason:</p>
                    <p style="margin:8px 0 0;color:#991b1b;font-size:14px;line-height:1.5;">
                      ${comment}
                    </p>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <a href="${actionUrl}"
                       style="display:inline-block;padding:14px 40px;background:linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%);color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;border-radius:8px;letter-spacing:0.3px;"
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
                <a href="${actionUrl}" style="color:#6366f1;font-size:13px;text-decoration:underline;">${actionUrl}</a>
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

  const text = `Stage Rejected

Your submission for "${formTitle}" has been rejected at stage "${stageName}".

Rejected by: ${approverName}

Reason: ${comment}

View submission: ${actionUrl}

This is an automated notification from FormFlow.`;

  return { subject, html, text };
}
