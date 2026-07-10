// ---------------------------------------------------------------------------
// Invite Email Template
// ---------------------------------------------------------------------------

export interface InviteEmailData {
  companyName: string;
  inviterEmail: string;
  role: string;
  acceptUrl: string;
}

interface EmailContent {
  html: string;
  text: string;
}

/**
 * Generate an HTML invite email with a plain-text fallback.
 *
 * The HTML uses inline styles for maximum email-client compatibility
 * and a responsive, mobile-friendly layout.
 */
export function generateInviteEmail(data: InviteEmailData): EmailContent {
  const { companyName, inviterEmail, role, acceptUrl } = data;

  const formattedRole = role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>You've been invited to join ${companyName}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;">
    <tr>
      <td align="center" style="padding:40px 20px;">

        <!-- Container -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px rgba(0,0,0,0.07);">

          <!-- Header -->
          <tr>
            <td style="background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);padding:32px 40px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;letter-spacing:-0.5px;">
                You're Invited!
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
                <strong>${inviterEmail}</strong> has invited you to join
                <strong>${companyName}</strong> as a <strong>${formattedRole}</strong>.
              </p>
              <p style="margin:0 0 32px;color:#374151;font-size:16px;line-height:1.6;">
                Click the button below to accept the invitation and set up your account:
              </p>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <a href="${acceptUrl}"
                       style="display:inline-block;padding:14px 40px;background:linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%);color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;border-radius:8px;letter-spacing:0.3px;"
                       target="_blank">
                      Accept Invitation
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Expiry Notice -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:32px;">
                <tr>
                  <td style="background-color:#fef3c7;border-left:4px solid #f59e0b;padding:16px 20px;border-radius:0 8px 8px 0;">
                    <p style="margin:0;color:#92400e;font-size:14px;line-height:1.5;">
                      ⏰ This invitation expires in <strong>48 hours</strong>. Please accept it before then.
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Fallback URL -->
              <p style="margin:32px 0 0;color:#9ca3af;font-size:13px;line-height:1.5;">
                If the button doesn't work, copy and paste this URL into your browser:
              </p>
              <p style="margin:4px 0 0;word-break:break-all;">
                <a href="${acceptUrl}" style="color:#6366f1;font-size:13px;text-decoration:underline;">${acceptUrl}</a>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f9fafb;padding:24px 40px;border-top:1px solid #e5e7eb;">
              <p style="margin:0;color:#9ca3af;font-size:12px;text-align:center;line-height:1.5;">
                This email was sent by the ${companyName} team via FormFlow.
                If you weren't expecting this invitation, you can safely ignore this email.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `You're Invited to ${companyName}!

${inviterEmail} has invited you to join ${companyName} as a ${formattedRole}.

Accept the invitation by visiting: ${acceptUrl}

⏰ This invitation expires in 48 hours.

If you weren't expecting this invitation, you can safely ignore this email.`;

  return { html, text };
}
