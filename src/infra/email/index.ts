import nodemailer, { type Transporter } from "nodemailer";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Email client singleton
// ---------------------------------------------------------------------------
let transporter: Transporter | null = null;

export interface SendMailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string;
}

/**
 * Get or create the mail transporter.
 */
function getTransporter(): Transporter {
  if (transporter) {
    return transporter;
  }

  const host = process.env["SMTP_HOST"];
  const port = parseInt(process.env["SMTP_PORT"] ?? "587", 10);
  const user = process.env["SMTP_USER"];
  const pass = process.env["SMTP_PASSWORD"];

  if (!host || !user || !pass) {
    logger.warn(
      "Email transporter not configured — SMTP_HOST, SMTP_USER, or SMTP_PASSWORD missing",
    );

    // Return a no-op transporter in dev
    transporter = nodemailer.createTransport({ jsonTransport: true });
    return transporter;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
  });

  logger.info("✅ Email transporter configured");
  return transporter;
}

/**
 * Send an email.
 */
export async function sendMail(options: SendMailOptions): Promise<void> {
  const from = process.env["SMTP_FROM"] ?? "noreply@example.com";

  try {
    const info = await getTransporter().sendMail({
      from,
      ...options,
    });

    logger.info("Email sent", {
      to: options.to,
      subject: options.subject,
      messageId: info.messageId,
    });
  } catch (error) {
    logger.error("Failed to send email", {
      to: options.to,
      subject: options.subject,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

/**
 * Verify SMTP connection on startup.
 */
export async function verifyEmailConnection(): Promise<boolean> {
  try {
    await getTransporter().verify();
    logger.info("✅ SMTP connection verified");
    return true;
  } catch (error) {
    logger.warn("SMTP verification failed — emails may not be sent", {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}
