import { z } from "zod";
import { sanitizeString } from "@/shared/utils/sanitize";

// ---------------------------------------------------------------------------
// Shared refinements
// ---------------------------------------------------------------------------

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
 * Sanitized string: trimmed + HTML tags stripped.
 * Used for all free-text inputs to prevent stored XSS.
 */
const sanitizedString = z.string().transform(sanitizeString);

// ---------------------------------------------------------------------------
// POST /api/v1/auth/register
// ---------------------------------------------------------------------------
export const registerSchema = z
  .object({
    companyName: sanitizedString.pipe(
      z.string().min(1, "Company name is required").max(255),
    ),
    companySlug: sanitizedString.pipe(
      z
        .string()
        .min(2, "Company slug must be at least 2 characters")
        .max(63, "Company slug must be at most 63 characters")
        .regex(
          /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
          "Company slug must be lowercase alphanumeric with hyphens, no leading/trailing hyphens",
        ),
    ),
    adminName: sanitizedString.pipe(
      z.string().min(1, "Admin name is required").max(255),
    ),
    adminEmail: z
      .string()
      .email("Invalid email address")
      .transform((v) => v.toLowerCase().trim()),
    password: passwordSchema,
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/auth/login
// ---------------------------------------------------------------------------
export const loginSchema = z
  .object({
    email: z
      .string()
      .email("Invalid email address")
      .transform((v) => v.toLowerCase().trim()),
    password: z.string().min(1, "Password is required"),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/auth/refresh
// ---------------------------------------------------------------------------
export const refreshSchema = z
  .object({
    refreshToken: z.string().min(1, "Refresh token is required"),
  })
  .strict();

export type RefreshInput = z.infer<typeof refreshSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/auth/logout
// ---------------------------------------------------------------------------
export const logoutSchema = z
  .object({
    refreshToken: z.string().min(1, "Refresh token is required"),
  })
  .strict();

export type LogoutInput = z.infer<typeof logoutSchema>;
