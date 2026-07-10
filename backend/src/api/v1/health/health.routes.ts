import { Router } from "express";
import { successResponse } from "@/shared/utils/apiResponse";

const router = Router();

/**
 * GET /api/v1/health
 * Basic health check endpoint.
 */
router.get("/health", (_req, res) => {
  successResponse(res, {
    status: "ok",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  }, "Service is healthy");
});

export default router;
