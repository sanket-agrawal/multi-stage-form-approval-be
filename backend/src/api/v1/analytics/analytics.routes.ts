import { Router } from "express";
import { asyncHandler } from "@/shared/utils/asyncHandler";
import { authenticate } from "@/shared/middlewares/authenticate";
import { authorize } from "@/shared/middlewares/authorize";
import * as analyticsController from "./analytics.controller";

const router = Router();

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/analytics/overview
 * Protected — ADMIN / SUPER_ADMIN only
 * Get analytics overview: submission stats, completion time, bottlenecks.
 */
router.get(
  "/overview",
  authenticate,
  authorize("ADMIN", "SUPER_ADMIN"),
  asyncHandler(analyticsController.getOverview),
);

export default router;
