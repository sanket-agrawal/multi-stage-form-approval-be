import { prisma } from "@/infra/prisma";
import { enqueueEmail } from "@/infra/email/emailQueue";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Plan limits — same as checkPlanLimit middleware
// ---------------------------------------------------------------------------

const FREE_FORM_LIMIT = 1;

// ---------------------------------------------------------------------------
// Plan Enforcement on Downgrade
// ---------------------------------------------------------------------------

/**
 * Enforce plan limits when a company downgrades from PAID → FREE.
 *
 * Rules:
 * - Don't delete any data
 * - Published forms beyond the FREE limit are marked as ARCHIVED (read-only)
 * - Company admin is notified via email about which forms were archived
 */
export async function enforceDowngrade(companyId: string): Promise<void> {
  logger.info("Enforcing plan downgrade for company", { companyId });

  // 1. Count active (non-archived) forms
  const activeForms = await prisma.form.findMany({
    where: {
      companyId,
      status: { not: "ARCHIVED" },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, title: true, status: true },
  });

  if (activeForms.length <= FREE_FORM_LIMIT) {
    logger.info("Company within FREE plan limits, no archiving needed", {
      companyId,
      formCount: activeForms.length,
    });
    return;
  }

  // 2. Keep the first N forms, archive the rest
  const formsToKeep = activeForms.slice(0, FREE_FORM_LIMIT);
  const formsToArchive = activeForms.slice(FREE_FORM_LIMIT);

  const archiveIds = formsToArchive.map((f) => f.id);

  await prisma.form.updateMany({
    where: { id: { in: archiveIds } },
    data: { status: "ARCHIVED" },
  });

  logger.info("Forms archived due to plan downgrade", {
    companyId,
    archivedCount: formsToArchive.length,
    keptCount: formsToKeep.length,
    archivedForms: formsToArchive.map((f) => f.title),
  });

  // 3. Notify company admin(s)
  const admins = await prisma.user.findMany({
    where: {
      companyId,
      role: { in: ["ADMIN", "SUPER_ADMIN"] },
      isActive: true,
    },
    select: { email: true, firstName: true },
  });

  const archivedList = formsToArchive.map((f) => `• ${f.title}`).join("\n");
  const archivedListHtml = formsToArchive
    .map((f) => `<li>${f.title}</li>`)
    .join("");

  const appName = process.env["APP_NAME"] ?? "FormFlow";

  for (const admin of admins) {
    await enqueueEmail({
      to: admin.email,
      subject: `${appName} — Plan downgraded: some forms have been archived`,
      html: `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;">
    <tr><td align="center" style="padding:40px 20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px rgba(0,0,0,0.07);">
        <tr><td style="background:linear-gradient(135deg,#f59e0b 0%,#d97706 100%);padding:32px 40px;text-align:center;">
          <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;">Plan Downgraded</h1>
        </td></tr>
        <tr><td style="padding:40px;color:#374151;font-size:16px;line-height:1.6;">
          <p>Hi ${admin.firstName},</p>
          <p>Your company's plan has been downgraded to <strong>FREE</strong>. The FREE plan allows up to <strong>${FREE_FORM_LIMIT}</strong> active form template(s).</p>
          <p>The following forms have been <strong>archived</strong> (read-only):</p>
          <ul style="color:#dc2626;">${archivedListHtml}</ul>
          <p>Archived forms and their submissions are <strong>not deleted</strong> — they're just read-only. Upgrade your plan to restore full access.</p>
        </td></tr>
        <tr><td style="background-color:#f9fafb;padding:20px 40px;border-top:1px solid #e5e7eb;">
          <p style="margin:0;color:#9ca3af;font-size:12px;text-align:center;">This is an automated notification from ${appName}.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
      text: `Hi ${admin.firstName},\n\nYour company's plan has been downgraded to FREE. The following forms have been archived:\n\n${archivedList}\n\nArchived forms and their submissions are not deleted — they're just read-only. Upgrade your plan to restore full access.\n\n— ${appName}`,
    });
  }

  logger.info("Downgrade notifications sent to admins", {
    companyId,
    adminCount: admins.length,
  });
}
