import type { Request, Response, NextFunction } from "express";
import { UnauthorizedError } from "./AppError";
import { logger } from "@/shared/utils/logger";

/**
 * Placeholder auth middleware.
 *
 * In production this should verify a JWT from the Authorization header
 * and attach the decoded user payload to `req.user`.
 *
 * TODO: Replace with real JWT verification once the auth module is implemented.
 */
export function auth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    throw new UnauthorizedError("Missing or malformed authorization header");
  }

  const token = authHeader.split(" ")[1];

  if (!token) {
    throw new UnauthorizedError("Token not provided");
  }

  // TODO: Verify JWT and extract user payload
  // const decoded = jwt.verify(token, env.JWT_SECRET);
  // req.user = decoded;

  logger.debug("Auth middleware passed (stub)", { path: req.path });
  next();
}
