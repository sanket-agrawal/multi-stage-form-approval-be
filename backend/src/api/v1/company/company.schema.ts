import { z } from "zod";
import { sanitizeString } from "@/shared/utils/sanitize";

// ---------------------------------------------------------------------------
// Shared refinements
// ---------------------------------------------------------------------------

/**
 * Sanitized string: trimmed + HTML tags stripped.
 * Used for all free-text inputs to prevent stored XSS.
 */
const sanitizedString = z.string().transform(sanitizeString);

/**
 * Password must be at least 8 characters and contain:
 *   - At least one uppercase letter
 *   - At least one digit
 *   - At least one special character
 */
const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[0-9]/, "Password must contain at least one digit")
  .regex(
    /[^a-zA-Z0-9]/,
    "Password must contain at least one special character",
  );

/**
 * Roles that can be assigned via invite or role update.
 * ADMIN and SUPER_ADMIN cannot be assigned this way — only through
 * direct DB operations or registration.
 */
const assignableRoleSchema = z.enum(["MEMBER", "MANAGER", "VIEWER"], {
  message: "Role must be one of: MEMBER, MANAGER, VIEWER",
});

// ---------------------------------------------------------------------------
// PATCH /api/v1/company — Update company settings
// ---------------------------------------------------------------------------
export const updateCompanySchema = z
  .object({
    name: sanitizedString
      .pipe(z.string().min(1, "Company name cannot be empty").max(255))
      .optional(),
    logoUrl: z.string().url("Logo URL must be a valid URL").optional(),
    customEmailDomain: sanitizedString
      .pipe(
        z
          .string()
          .min(3, "Domain must be at least 3 characters")
          .max(253, "Domain is too long")
          .regex(
            /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/,
            "Invalid domain format",
          ),
      )
      .optional(),
  })
  .strict()
  .refine(
    (data) => data.name !== undefined || data.logoUrl !== undefined || data.customEmailDomain !== undefined,
    { message: "At least one field must be provided for update" },
  );

export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/company/invite — Invite a member
// ---------------------------------------------------------------------------
export const inviteMemberSchema = z
  .object({
    email: z
      .string()
      .email("Invalid email address")
      .transform((v) => v.toLowerCase().trim()),
    role: assignableRoleSchema,
    firstName: sanitizedString.pipe(
      z.string().min(1, "First name is required").max(100),
    ),
    lastName: sanitizedString.pipe(
      z.string().min(1, "Last name is required").max(100),
    ),
  })
  .strict();

export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/company/invite/accept — Accept an invitation
// ---------------------------------------------------------------------------
export const acceptInviteSchema = z
  .object({
    token: z.string().min(1, "Invite token is required"),
    password: passwordSchema,
    firstName: sanitizedString.pipe(
      z.string().min(1, "First name is required").max(100),
    ),
    lastName: sanitizedString.pipe(
      z.string().min(1, "Last name is required").max(100),
    ),
  })
  .strict();

export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;

// ---------------------------------------------------------------------------
// PATCH /api/v1/company/members/:userId/role — Update member role
// ---------------------------------------------------------------------------
export const updateMemberRoleSchema = z
  .object({
    role: assignableRoleSchema,
  })
  .strict();

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/company/members — Pagination query params
// ---------------------------------------------------------------------------
export const paginationSchema = z.object({
  page: z.coerce
    .number()
    .int("Page must be an integer")
    .positive("Page must be positive")
    .default(1),
  limit: z.coerce
    .number()
    .int("Limit must be an integer")
    .positive("Limit must be positive")
    .max(100, "Limit cannot exceed 100")
    .default(20),
});

export type PaginationInput = z.infer<typeof paginationSchema>;
