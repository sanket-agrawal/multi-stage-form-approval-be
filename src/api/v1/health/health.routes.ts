import { Router, type Request, type Response } from "express";
import { prisma } from "@/infra/prisma";
import { getRedisClient } from "@/infra/redis";
import { getQueue } from "@/infra/bullmq";
import { logger } from "@/shared/utils/logger";

const router = Router();

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ServiceStatus {
  status: "ok" | "down";
  latencyMs?: number;
  error?: string;
}

interface HealthResponse {
  status: "ok" | "degraded" | "down";
  services: {
    db: ServiceStatus;
    redis: ServiceStatus;
    queue: ServiceStatus;
  };
  uptime: number;
  version: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function checkDatabase(): Promise<ServiceStatus> {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { status: "ok", latencyMs: Date.now() - start };
  } catch (error) {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function checkRedis(): Promise<ServiceStatus> {
  const start = Date.now();
  try {
    const redis = getRedisClient();
    const result = await redis.ping();
    return {
      status: result === "PONG" ? "ok" : "down",
      latencyMs: Date.now() - start,
    };
  } catch (error) {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function checkQueue(): Promise<ServiceStatus> {
  const start = Date.now();
  try {
    const queue = getQueue("notifications");
    // Attempt to get queue info — this validates the BullMQ connection
    await queue.getJobCounts();
    return { status: "ok", latencyMs: Date.now() - start };
  } catch (error) {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// ---------------------------------------------------------------------------
// GET /api/v1/health
// ---------------------------------------------------------------------------

/**
 * Comprehensive health check endpoint.
 *
 * Checks: Prisma (SELECT 1), Redis (PING), BullMQ (queue reachable).
 * Returns overall status and per-service breakdown.
 * No auth required — designed for UptimeRobot / load balancers.
 */
router.get("/health", async (_req: Request, res: Response) => {
  try {
    const [db, redis, queue] = await Promise.all([checkDatabase(), checkRedis(), checkQueue()]);

    const services = { db, redis, queue };
    const statuses = [db.status, redis.status, queue.status];

    let status: HealthResponse["status"];
    if (statuses.every((s) => s === "ok")) {
      status = "ok";
    } else if (statuses.every((s) => s === "down")) {
      status = "down";
    } else {
      status = "degraded";
    }

    const response: HealthResponse = {
      status,
      services,
      uptime: process.uptime(),
      version: process.env["npm_package_version"] ?? "1.0.0",
    };

    const httpStatus = status === "down" ? 503 : status === "degraded" ? 200 : 200;

    res.status(httpStatus).json(response);
  } catch (error) {
    logger.error("Health check failed unexpectedly", {
      error: error instanceof Error ? error.message : String(error),
    });

    res.status(503).json({
      status: "down",
      services: {
        db: { status: "down" },
        redis: { status: "down" },
        queue: { status: "down" },
      },
      uptime: process.uptime(),
      version: process.env["npm_package_version"] ?? "1.0.0",
    } satisfies HealthResponse);
  }
});

export default router;
