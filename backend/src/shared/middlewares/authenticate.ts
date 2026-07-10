import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import type { UserRole } from "@prisma/client";
import { env } from "@/config";
import { errorResponse } from "@/shared/utils/apiResponse";
import { logger } from "@/shared/utils/logger";

/**
 * JWT payload shape embedded in access tokens.
 */
interface AccessTokenPayload {
  userId: string;
  companyId: string;
  role: UserRole;
  iat: number;
  exp: number;
}

/**
 * Authentication middleware.
 *
 * Extracts the Bearer token from the `Authorization` header, verifies the
 * JWT signature and expiry, and attaches the decoded payload to `req.user`.
 *
 * Returns a uniform 401 apiResponse on any failure — never leaks internal
 * details about *why* the token was rejected.
 */
export function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    errorResponse(res, "Missing or malformed authorization header", 401);
    return;
  }

  const token = authHeader.split(" ")[1];

  if (!token) {
    errorResponse(res, "Token not provided", 401);
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as AccessTokenPayload;

    // Attach user payload to the request
    req.user = {
      userId: decoded.userId,
      companyId: decoded.companyId,
      role: decoded.role,
    };

    next();
  } catch (err) {
    const message =
      err instanceof jwt.TokenExpiredError
        ? "Token has expired"
        : "Invalid token";

    logger.debug("Authentication failed", {
      path: req.path,
      reason: err instanceof Error ? err.message : String(err),
    });

    errorResponse(res, message, 401);
  }
}
