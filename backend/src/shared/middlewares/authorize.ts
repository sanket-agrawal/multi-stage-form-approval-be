import type { Request, Response, NextFunction } from "express";
import type { UserRole } from "@prisma/client";
import { errorResponse } from "@/shared/utils/apiResponse";
import { logger } from "@/shared/utils/logger";

/**
 * Role-based access control (RBAC) middleware factory.
 *
 * Usage:
 *   router.get("/admin", authenticate, authorize("ADMIN", "SUPER_ADMIN"), handler);
 *
 * Must be placed AFTER the `authenticate` middleware so that `req.user` is set.
 * Returns 403 via uniform apiResponse if the user's role is not in the
 * allowed list.
 */
export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user;

    if (!user) {
      logger.warn("authorize called without req.user — authenticate middleware missing?", {
        path: req.path,
      });
      errorResponse(res, "Authentication required", 401);
      return;
    }

    if (!allowedRoles.includes(user.role)) {
      logger.warn("Authorization failed — insufficient role", {
        path: req.path,
        userRole: user.role,
        allowedRoles,
        userId: user.userId,
      });
      errorResponse(res, "Insufficient permissions", 403);
      return;
    }

    next();
  };
}
