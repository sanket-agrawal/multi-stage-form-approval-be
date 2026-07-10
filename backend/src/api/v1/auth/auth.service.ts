import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import type { UserRole } from "@prisma/client";
import { prisma } from "@/infra/prisma";
import { getRedisClient } from "@/infra/redis";
import { env } from "@/config";
import { logger } from "@/shared/utils/logger";
import {
  ConflictError,
  UnauthorizedError,
} from "@/shared/middlewares/AppError";
import type { RegisterInput, LoginInput } from "./auth.schema";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const BCRYPT_ROUNDS = 12;
const REDIS_REFRESH_PREFIX = "refresh_token:";
const REDIS_BLACKLIST_PREFIX = "blacklist:";

// ---------------------------------------------------------------------------
// Token types
// ---------------------------------------------------------------------------
export interface JwtPayload {
  userId: string;
  companyId: string;
  role: UserRole;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  companyId: string;
  companyName: string;
  companySlug: string;
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

/**
 * Parse a duration string like "15m" or "7d" to seconds.
 */
function parseDurationToSeconds(duration: string): number {
  const match = duration.match(/^(\d+)([smhd])$/);
  if (!match?.[1] || !match[2]) {
    throw new Error(`Invalid duration format: ${duration}`);
  }

  const value = parseInt(match[1], 10);
  const unit = match[2];

  switch (unit) {
    case "s":
      return value;
    case "m":
      return value * 60;
    case "h":
      return value * 3600;
    case "d":
      return value * 86400;
    default:
      throw new Error(`Unknown duration unit: ${unit}`);
  }
}

/**
 * Generate a signed JWT.
 * Converts the human-readable duration (e.g. "15m") to seconds so the
 * `expiresIn` option satisfies the `number` overload in @types/jsonwebtoken.
 */
function signToken(
  payload: JwtPayload,
  secret: string,
  expiresIn: string,
): string {
  const expiresInSeconds = parseDurationToSeconds(expiresIn);
  return jwt.sign(payload, secret, { expiresIn: expiresInSeconds });
}

/**
 * Generate an access + refresh token pair and store the refresh token hash
 * in Redis with a TTL matching the refresh token expiry.
 */
async function generateTokenPair(payload: JwtPayload): Promise<TokenPair> {
  const accessToken = signToken(payload, env.JWT_SECRET, env.JWT_EXPIRES_IN);
  const refreshToken = signToken(
    payload,
    env.JWT_REFRESH_SECRET,
    env.JWT_REFRESH_EXPIRES_IN,
  );

  // Store refresh token hash in Redis
  const redis = getRedisClient();
  const refreshHash = await bcrypt.hash(refreshToken, 10);
  const ttlSeconds = parseDurationToSeconds(env.JWT_REFRESH_EXPIRES_IN);
  await redis.set(
    `${REDIS_REFRESH_PREFIX}${payload.userId}:${refreshHash.slice(-16)}`,
    JSON.stringify({
      hash: refreshHash,
      userId: payload.userId,
      companyId: payload.companyId,
      role: payload.role,
    }),
    "EX",
    ttlSeconds,
  );

  return { accessToken, refreshToken };
}

// ---------------------------------------------------------------------------
// Service methods
// ---------------------------------------------------------------------------

/**
 * Register a new company with its first admin user.
 * Runs inside a Prisma transaction to ensure atomicity.
 */
export async function register(input: RegisterInput): Promise<{
  user: AuthUser;
  tokens: TokenPair;
}> {
  const { companyName, companySlug, adminName, adminEmail, password } = input;

  // Check for existing email
  const existingUser = await prisma.user.findUnique({
    where: { email: adminEmail },
  });
  if (existingUser) {
    throw new ConflictError("A user with this email already exists");
  }

  // Check for existing slug
  const existingCompany = await prisma.company.findUnique({
    where: { slug: companySlug },
  });
  if (existingCompany) {
    throw new ConflictError("A company with this slug already exists");
  }

  // Hash password
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  // Split admin name into first/last
  const nameParts = adminName.trim().split(/\s+/);
  const firstName = nameParts[0] ?? adminName;
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";

  // Atomic transaction: create company → create admin user
  const { company, user } = await prisma.$transaction(async (tx) => {
    const newCompany = await tx.company.create({
      data: {
        name: companyName,
        slug: companySlug,
      },
    });

    const newUser = await tx.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        firstName,
        lastName,
        role: "ADMIN",
        companyId: newCompany.id,
        emailVerified: false,
        isActive: true,
      },
    });

    return { company: newCompany, user: newUser };
  });

  const jwtPayload: JwtPayload = {
    userId: user.id,
    companyId: company.id,
    role: user.role,
  };

  const tokens = await generateTokenPair(jwtPayload);

  logger.info("New company registered", {
    companyId: company.id,
    userId: user.id,
    companySlug: company.slug,
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      companyId: company.id,
      companyName: company.name,
      companySlug: company.slug,
    },
    tokens,
  };
}

/**
 * Authenticate a user by email + password.
 * Returns JWT token pair on success.
 */
export async function login(input: LoginInput): Promise<{
  user: AuthUser;
  tokens: TokenPair;
}> {
  const { email, password } = input;

  // Fetch user with company — use email (globally unique)
  const user = await prisma.user.findUnique({
    where: { email },
    include: { company: true },
  });

  if (!user) {
    throw new UnauthorizedError("Invalid email or password");
  }

  if (!user.isActive) {
    throw new UnauthorizedError("Account has been deactivated");
  }

  // Verify password
  const isValid = await bcrypt.compare(password, user.passwordHash);
  if (!isValid) {
    throw new UnauthorizedError("Invalid email or password");
  }

  // Update last login timestamp
  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const jwtPayload: JwtPayload = {
    userId: user.id,
    companyId: user.companyId,
    role: user.role,
  };

  const tokens = await generateTokenPair(jwtPayload);

  logger.info("User logged in", { userId: user.id, companyId: user.companyId });

  return {
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      companyId: user.companyId,
      companyName: user.company.name,
      companySlug: user.company.slug,
    },
    tokens,
  };
}

/**
 * Refresh tokens: verify the old refresh token, blacklist it,
 * and issue a new access + refresh token pair (rotation).
 */
export async function refreshTokens(
  oldRefreshToken: string,
): Promise<TokenPair> {
  const redis = getRedisClient();

  // Verify the refresh token signature and expiry
  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(
      oldRefreshToken,
      env.JWT_REFRESH_SECRET,
    ) as JwtPayload;
  } catch {
    throw new UnauthorizedError("Invalid or expired refresh token");
  }

  // Check if token is blacklisted
  const isBlacklisted = await redis.exists(
    `${REDIS_BLACKLIST_PREFIX}${oldRefreshToken}`,
  );
  if (isBlacklisted) {
    logger.warn("Attempted to use blacklisted refresh token", {
      userId: decoded.userId,
    });
    throw new UnauthorizedError("Refresh token has been revoked");
  }

  // Verify user still exists and is active
  const user = await prisma.user.findFirst({
    where: {
      id: decoded.userId,
      companyId: decoded.companyId,
      isActive: true,
    },
  });

  if (!user) {
    throw new UnauthorizedError("User not found or inactive");
  }

  // Blacklist the old refresh token immediately
  await blacklistRefreshToken(oldRefreshToken);

  // Issue new token pair
  const newPayload: JwtPayload = {
    userId: decoded.userId,
    companyId: decoded.companyId,
    role: decoded.role,
  };

  const tokens = await generateTokenPair(newPayload);

  logger.debug("Tokens refreshed", { userId: decoded.userId });

  return tokens;
}

/**
 * Logout: blacklist the provided refresh token so it can no longer be used.
 * TTL is set to the remaining time until the token's natural expiry.
 */
export async function logout(refreshToken: string): Promise<void> {
  await blacklistRefreshToken(refreshToken);

  // Attempt to decode for logging (non-critical if it fails)
  try {
    const decoded = jwt.decode(refreshToken) as JwtPayload | null;
    if (decoded) {
      logger.info("User logged out", { userId: decoded.userId });
    }
  } catch {
    // Token was invalid — blacklist was still set, so this is fine
  }
}

/**
 * Get the currently authenticated user's profile.
 * Always scopes the query to the user's companyId for multi-tenancy.
 */
export async function getMe(
  userId: string,
  companyId: string,
): Promise<AuthUser> {
  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      companyId, // Multi-tenant scope
      isActive: true,
    },
    include: { company: true },
  });

  if (!user) {
    throw new UnauthorizedError("User not found");
  }

  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    companyId: user.companyId,
    companyName: user.company.name,
    companySlug: user.company.slug,
  };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Add a refresh token to the Redis blacklist.
 * TTL = remaining time until the token's natural expiry.
 */
async function blacklistRefreshToken(token: string): Promise<void> {
  const redis = getRedisClient();

  let remainingTtl: number;
  try {
    const decoded = jwt.decode(token) as { exp?: number } | null;
    if (decoded?.exp) {
      remainingTtl = Math.max(decoded.exp - Math.floor(Date.now() / 1000), 0);
    } else {
      remainingTtl = parseDurationToSeconds(env.JWT_REFRESH_EXPIRES_IN);
    }
  } catch {
    remainingTtl = parseDurationToSeconds(env.JWT_REFRESH_EXPIRES_IN);
  }

  if (remainingTtl > 0) {
    await redis.set(
      `${REDIS_BLACKLIST_PREFIX}${token}`,
      "1",
      "EX",
      remainingTtl,
    );
  }
}
