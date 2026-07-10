import { Resend } from "resend";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface ResendMailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
}

// ---------------------------------------------------------------------------
// Singleton Resend client
// ---------------------------------------------------------------------------
let resendClient: Resend | null = null;

function getResendClient(): Resend | null {
  if (resendClient) {
    return resendClient;
  }

  const apiKey = process.env["RESEND_API_KEY"];

  if (!apiKey) {
    logger.warn(
      "Resend API key not configured — emails will be logged to console only",
    );
    return null;
  }

  resendClient = new Resend(apiKey);
  logger.info("✅ Resend email client initialized");
  return resendClient;
}

// ---------------------------------------------------------------------------
// Send email via Resend
// ---------------------------------------------------------------------------

/**
 * Send an email through the Resend API.
 *
 * In development, if `RESEND_API_KEY` is not set, the email content
 * is logged to the console instead of being sent.
 */
export async function sendResendMail(options: ResendMailOptions): Promise<void> {
  const defaultFrom =
    process.env["RESEND_FROM_EMAIL"] ?? "noreply@example.com";

  const from = options.from ?? defaultFrom;
  const client = getResendClient();

  if (!client) {
    // Dev fallback: log email instead of sending
    logger.info("📧 [DEV] Email would be sent:", {
      from,
      to: options.to,
      subject: options.subject,
      textPreview: options.text?.slice(0, 200),
    });
    return;
  }

  try {
    const { data, error } = await client.emails.send({
      from,
      to: Array.isArray(options.to) ? options.to : [options.to],
      subject: options.subject,
      html: options.html,
      text: options.text,
      replyTo: options.replyTo,
    });

    if (error) {
      logger.error("Resend API returned an error", {
        to: options.to,
        subject: options.subject,
        error: error.message,
      });
      throw new Error(`Resend error: ${error.message}`);
    }

    logger.info("Email sent via Resend", {
      to: options.to,
      subject: options.subject,
      emailId: data?.id,
    });
  } catch (error) {
    logger.error("Failed to send email via Resend", {
      to: options.to,
      subject: options.subject,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}
