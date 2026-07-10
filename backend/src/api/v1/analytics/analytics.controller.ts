import type { Request, Response } from "express";
import { successResponse } from "@/shared/utils/apiResponse";
import * as analyticsService from "./analytics.service";

// ---------------------------------------------------------------------------
// GET /api/v1/analytics/overview
// ---------------------------------------------------------------------------

/**
 * Get analytics overview for the requester's company.
 *
 * Protected: ADMIN / SUPER_ADMIN only.
 *
 * Returns:
 * - Submissions grouped by status
 * - Average completion time
 * - Top forms by submission count
 * - Approval bottlenecks (stages with highest avg pending time)
 */
export async function getOverview(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;

  const overview = await analyticsService.getAnalyticsOverview(companyId);

  successResponse(res, overview, "Analytics overview retrieved successfully");
}
