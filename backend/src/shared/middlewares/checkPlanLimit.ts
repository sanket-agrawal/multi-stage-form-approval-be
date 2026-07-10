import type { Request, Response, NextFunction } from "express";
import type { SubscriptionPlan } from "@prisma/client";
import { prisma } from "@/infra/prisma";
import { errorResponse } from "@/shared/utils/apiResponse";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Plan limits configuration
// ---------------------------------------------------------------------------

type LimitableResource = "members" | "formTemplates";

interface PlanLimits {
  members: number;
  formTemplates: number;
}

/**
 * Plan limit definitions.
 * A value of `Infinity` means unlimited.
 */
const PLAN_LIMITS: Record<SubscriptionPlan, PlanLimits> = {
  FREE: { members: 5, formTemplates: 1 },
  STARTER: { members: Infinity, formTemplates: Infinity },
  PROFESSIONAL: { members: Infinity, formTemplates: Infinity },
  ENTERPRISE: { members: Infinity, formTemplates: Infinity },
};

// ---------------------------------------------------------------------------
// Resource counters — one per limitable resource
// ---------------------------------------------------------------------------

async function countResource(
  resource: LimitableResource,
  companyId: string,
): Promise<number> {
  switch (resource) {
    case "members":
      return prisma.user.count({
        where: { companyId, isActive: true },
      });
    case "formTemplates":
      return prisma.form.count({
        where: { companyId, status: { not: "ARCHIVED" } },
      });
  }
}

// ---------------------------------------------------------------------------
// Middleware factory
// ---------------------------------------------------------------------------

/**
 * Middleware that enforces subscription plan limits.
 *
 * Usage:
 *   router.post("/invite", authenticate, authorize("ADMIN"), checkPlanLimit("members"), handler);
 *
 * Must be placed AFTER `authenticate` so that `req.user` is available.
 * Returns 402 with an upgrade prompt if the current plan's limit has been reached.
 */
export function checkPlanLimit(resource: LimitableResource) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = req.user;

    if (!user) {
      logger.warn("checkPlanLimit called without req.user — authenticate middleware missing?", {
        path: req.path,
      });
      errorResponse(res, "Authentication required", 401);
      return;
    }

    const { companyId } = user;

    // Fetch the company's subscription
    const subscription = await prisma.subscription.findUnique({
      where: { companyId },
    });

    // Default to FREE if no subscription record exists
    const plan: SubscriptionPlan = subscription?.plan ?? "FREE";
    const limits = PLAN_LIMITS[plan];
    const maxAllowed = limits[resource];

    // Unlimited plans bypass the check
    if (maxAllowed === Infinity) {
      next();
      return;
    }

    const currentCount = await countResource(resource, companyId);

    if (currentCount >= maxAllowed) {
      logger.info("Plan limit reached", {
        companyId,
        resource,
        plan,
        currentCount,
        maxAllowed,
      });

      errorResponse(
        res,
        `You have reached the ${resource} limit for the ${plan} plan (${maxAllowed}). Please upgrade your plan to continue.`,
        402,
        {
          resource,
          currentCount,
          maxAllowed,
          plan,
          upgradeRequired: true,
        },
      );
      return;
    }

    next();
  };
}
