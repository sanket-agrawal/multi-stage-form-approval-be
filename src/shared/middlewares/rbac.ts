import type { Request, Response, NextFunction } from "express";
import { ForbiddenError } from "./AppError";
import { logger } from "@/shared/utils/logger";

/**
 * Role-based access control middleware factory.
 *
 * Usage:
 *   router.get("/admin", auth, rbac("ADMIN", "SUPER_ADMIN"), adminController);
 *
 * Expects `req.user.role` to be set by the auth middleware.
 */
export function rbac(...allowedRoles: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const user = (req as any).user as { role?: string } | undefined;

    if (!user?.role) {
      logger.warn("RBAC check failed — no role on user", { path: req.path });
      throw new ForbiddenError("Insufficient permissions");
    }

    if (!allowedRoles.includes(user.role)) {
      logger.warn("RBAC check failed", {
        path: req.path,
        userRole: user.role,
        allowedRoles,
      });
      throw new ForbiddenError("Insufficient permissions");
    }

    next();
  };
}
