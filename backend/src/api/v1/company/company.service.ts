import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { createHash } from "crypto";
import type { UserRole, SubscriptionPlan } from "@prisma/client";
import { prisma } from "@/infra/prisma";
import { getRedisClient } from "@/infra/redis";
import { env } from "@/config";
import { logger } from "@/shared/utils/logger";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PaymentRequiredError,
} from "@/shared/middlewares/AppError";
import { enqueueEmail } from "@/infra/email/emailQueue";
import { generateInviteEmail } from "@/infra/email/templates/invite";
import type {
  UpdateCompanyInput,
  InviteMemberInput,
  AcceptInviteInput,
  UpdateMemberRoleInput,
} from "./company.schema";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const BCRYPT_ROUNDS = 12;
const INVITE_TOKEN_EXPIRY = "48h";
const INVITE_TOKEN_TTL_SECONDS = 48 * 60 * 60; // 48 hours
const REDIS_INVITE_PREFIX = "invite:";

// ---------------------------------------------------------------------------
// JWT helper for invite tokens
// ---------------------------------------------------------------------------

interface InviteTokenPayload {
  companyId: string;
  email: string;
  role: UserRole;
  type: "invite";
  iat: number;
  exp: number;
}

function signInviteToken(payload: {
  companyId: string;
  email: string;
  role: UserRole;
}): string {
  return jwt.sign(
    { ...payload, type: "invite" as const },
    env.JWT_SECRET,
    { expiresIn: INVITE_TOKEN_EXPIRY },
  );
}

// ---------------------------------------------------------------------------
// Company queries
// ---------------------------------------------------------------------------

/** Safe shape returned to the client — no internal fields exposed. */
interface CompanyResponse {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  domain: string | null;
  createdAt: Date;
  updatedAt: Date;
  subscription: {
    plan: SubscriptionPlan;
    status: string;
  } | null;
}

/**
 * Get company details (with subscription) by ID.
 */
export async function getCompany(companyId: string): Promise<CompanyResponse> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    include: { subscription: true },
  });

  if (!company) {
    throw new NotFoundError("Company not found");
  }

  return {
    id: company.id,
    name: company.name,
    slug: company.slug,
    logo: company.logo,
    domain: company.domain,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
    subscription: company.subscription
      ? {
          plan: company.subscription.plan,
          status: company.subscription.status,
        }
      : null,
  };
}

/**
 * Update company settings.
 *
 * `customEmailDomain` requires a paid plan.
 */
export async function updateCompany(
  companyId: string,
  data: UpdateCompanyInput,
): Promise<CompanyResponse> {
  // If setting customEmailDomain, check plan
  if (data.customEmailDomain !== undefined) {
    const subscription = await prisma.subscription.findUnique({
      where: { companyId },
    });

    const plan = subscription?.plan ?? "FREE";

    if (plan === "FREE") {
      throw new PaymentRequiredError(
        "Custom email domain is available on paid plans only. Please upgrade to continue.",
      );
    }
  }

  const company = await prisma.company.update({
    where: { id: companyId },
    data: {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.logoUrl !== undefined && { logo: data.logoUrl }),
      ...(data.customEmailDomain !== undefined && {
        domain: data.customEmailDomain,
      }),
    },
    include: { subscription: true },
  });

  logger.info("Company updated", { companyId, fields: Object.keys(data) });

  return {
    id: company.id,
    name: company.name,
    slug: company.slug,
    logo: company.logo,
    domain: company.domain,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
    subscription: company.subscription
      ? {
          plan: company.subscription.plan,
          status: company.subscription.status,
        }
      : null,
  };
}

// ---------------------------------------------------------------------------
// Invite flow
// ---------------------------------------------------------------------------

interface InviteResponse {
  id: string;
  email: string;
  role: UserRole;
  status: string;
  expiresAt: Date;
  createdAt: Date;
}

/**
 * Invite a member to the company.
 *
 * 1. Check if email is already an active user in the company → 409
 * 2. Check if there's already a pending invite for this email → 409
 * 3. Generate JWT invite token with 48h expiry
 * 4. Hash the token, store hash in Redis with TTL for revocation
 * 5. Create Invite record in DB
 * 6. Queue invite email via BullMQ
 */
export async function inviteMember(
  companyId: string,
  inviterEmail: string,
  data: InviteMemberInput,
): Promise<InviteResponse> {
  const { email, role, firstName, lastName } = data;

  // Check if user already exists in this company
  const existingUser = await prisma.user.findFirst({
    where: { email, companyId, isActive: true },
  });

  if (existingUser) {
    throw new ConflictError("A user with this email is already a member of your company");
  }

  // Check for existing pending invite
  const existingInvite = await prisma.invite.findFirst({
    where: {
      email,
      companyId,
      status: "PENDING",
    },
  });

  if (existingInvite) {
    throw new ConflictError(
      "A pending invitation already exists for this email address",
    );
  }

  // Generate JWT invite token
  const token = signInviteToken({ companyId, email, role: role as UserRole });

  // Hash the token for Redis storage (for instant revocation checks)
  const tokenHash = createHash("sha256")
    .update(token)
    .digest("hex");

  // Store hash in Redis with TTL
  const redis = getRedisClient();
  await redis.set(
    `${REDIS_INVITE_PREFIX}${tokenHash}`,
    JSON.stringify({ companyId, email, role }),
    "EX",
    INVITE_TOKEN_TTL_SECONDS,
  );

  // Create invite record in DB
  const expiresAt = new Date(Date.now() + INVITE_TOKEN_TTL_SECONDS * 1000);

  const invite = await prisma.invite.create({
    data: {
      email,
      role: role as UserRole,
      token: tokenHash, // store the hash, not the raw token
      expiresAt,
      companyId,
    },
  });

  // Get company name for the email template
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true },
  });

  // Build accept URL
  const acceptUrl = `${env.FRONTEND_URL}/invite/accept?token=${encodeURIComponent(token)}`;

  // Generate email content
  const emailContent = generateInviteEmail({
    companyName: company?.name ?? "Your Organization",
    inviterEmail,
    role: formattedRoleName(role),
    acceptUrl,
  });

  // Queue email
  await enqueueEmail({
    to: email,
    subject: `You've been invited to join ${company?.name ?? "a team"} on FormFlow`,
    html: emailContent.html,
    text: emailContent.text,
  });

  logger.info("Member invited", {
    companyId,
    invitedEmail: email,
    role,
    inviteId: invite.id,
    firstName,
    lastName,
  });

  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    status: invite.status,
    expiresAt: invite.expiresAt,
    createdAt: invite.createdAt,
  };
}

/**
 * Accept an invitation and create a user account.
 *
 * Edge cases handled:
 *   - Expired token → 400
 *   - Already accepted → 409
 *   - Email mismatch → 403
 *   - Token revoked (not in Redis) → 400
 */
export async function acceptInvite(
  data: AcceptInviteInput,
): Promise<{
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: UserRole;
    companyId: string;
    companyName: string;
  };
}> {
  const { token, password, firstName, lastName } = data;

  // 1. Verify JWT signature and expiry
  let decoded: InviteTokenPayload;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET) as InviteTokenPayload;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new BadRequestError("Invitation has expired. Please request a new one.");
    }
    throw new BadRequestError("Invalid invitation token");
  }

  // Verify token type
  if (decoded.type !== "invite") {
    throw new BadRequestError("Invalid token type");
  }

  // 2. Check Redis for token hash (instant revocation check)
  const tokenHash = createHash("sha256")
    .update(token)
    .digest("hex");

  const redis = getRedisClient();
  const redisEntry = await redis.get(`${REDIS_INVITE_PREFIX}${tokenHash}`);

  if (!redisEntry) {
    throw new BadRequestError(
      "Invitation has expired or been revoked. Please request a new one.",
    );
  }

  // 3. Find the invite record in DB
  const invite = await prisma.invite.findUnique({
    where: { token: tokenHash },
    include: { company: true },
  });

  if (!invite) {
    throw new BadRequestError("Invitation not found");
  }

  // 4. Check invite status
  if (invite.status === "ACCEPTED") {
    throw new ConflictError("This invitation has already been accepted");
  }

  if (invite.status === "REVOKED" || invite.status === "EXPIRED") {
    throw new BadRequestError(
      "This invitation is no longer valid. Please request a new one.",
    );
  }

  // 5. Verify email matches the invite
  if (invite.email !== decoded.email) {
    throw new ForbiddenError("Email address does not match the invitation");
  }

  // 6. Check if user with this email already exists
  const existingUser = await prisma.user.findUnique({
    where: { email: decoded.email },
  });

  if (existingUser) {
    throw new ConflictError("An account with this email already exists");
  }

  // 7. Create user and update invite in a transaction
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const newUser = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: decoded.email,
        passwordHash,
        firstName,
        lastName,
        role: decoded.role,
        companyId: decoded.companyId,
        emailVerified: true, // Verified via invite token
        isActive: true,
      },
    });

    await tx.invite.update({
      where: { id: invite.id },
      data: { status: "ACCEPTED" },
    });

    return user;
  });

  // 8. Remove the token from Redis (one-time use)
  await redis.del(`${REDIS_INVITE_PREFIX}${tokenHash}`);

  logger.info("Invite accepted — user created", {
    userId: newUser.id,
    companyId: decoded.companyId,
    email: decoded.email,
    role: decoded.role,
  });

  return {
    user: {
      id: newUser.id,
      email: newUser.email,
      firstName: newUser.firstName,
      lastName: newUser.lastName,
      role: newUser.role,
      companyId: newUser.companyId,
      companyName: invite.company.name,
    },
  };
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

interface MemberResponse {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatar: string | null;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

/**
 * List company members with pagination.
 * Only returns active members. Sorted by createdAt DESC.
 */
export async function getMembers(
  companyId: string,
  page: number,
  limit: number,
): Promise<{ members: MemberResponse[]; total: number }> {
  const skip = (page - 1) * limit;

  const [members, total] = await Promise.all([
    prisma.user.findMany({
      where: { companyId, isActive: true },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        avatar: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    }),
    prisma.user.count({
      where: { companyId, isActive: true },
    }),
  ]);

  return { members, total };
}

/**
 * Update a member's role.
 * Prevents the last ADMIN from being demoted.
 */
export async function updateMemberRole(
  companyId: string,
  targetUserId: string,
  data: UpdateMemberRoleInput,
): Promise<MemberResponse> {
  // Find target user scoped to company
  const targetUser = await prisma.user.findFirst({
    where: { id: targetUserId, companyId, isActive: true },
  });

  if (!targetUser) {
    throw new NotFoundError("Member not found in your company");
  }

  // If demoting an admin, check that they're not the sole admin
  if (targetUser.role === "ADMIN" && (data.role as string) !== "ADMIN") {
    const adminCount = await prisma.user.count({
      where: { companyId, role: "ADMIN", isActive: true },
    });

    if (adminCount <= 1) {
      throw new BadRequestError(
        "Cannot demote the only admin. Promote another member to admin first.",
      );
    }
  }

  const updated = await prisma.user.update({
    where: { id: targetUserId },
    data: { role: data.role as UserRole },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      avatar: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });

  logger.info("Member role updated", {
    companyId,
    targetUserId,
    oldRole: targetUser.role,
    newRole: data.role,
  });

  return updated;
}

/**
 * Soft-delete a member (set isActive = false).
 *
 * Preserves all historical data (submissions, approvals).
 * Blocks deletion if the user is the sole ADMIN.
 */
export async function removeMember(
  companyId: string,
  targetUserId: string,
): Promise<MemberResponse> {
  // Find target user scoped to company
  const targetUser = await prisma.user.findFirst({
    where: { id: targetUserId, companyId, isActive: true },
  });

  if (!targetUser) {
    throw new NotFoundError("Member not found in your company");
  }

  // Block if sole admin
  if (targetUser.role === "ADMIN") {
    const adminCount = await prisma.user.count({
      where: { companyId, role: "ADMIN", isActive: true },
    });

    if (adminCount <= 1) {
      throw new BadRequestError(
        "Cannot remove the only admin. Promote another member to admin first.",
      );
    }
  }

  const deactivated = await prisma.user.update({
    where: { id: targetUserId },
    data: { isActive: false },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      avatar: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });

  logger.info("Member deactivated (soft delete)", {
    companyId,
    targetUserId,
    email: targetUser.email,
  });

  return deactivated;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formattedRoleName(role: string): string {
  return role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
}
