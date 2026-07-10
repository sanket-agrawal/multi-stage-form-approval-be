import Redis from "ioredis";
import { logger } from "@/shared/utils/logger";

let redisClient: Redis | null = null;

/**
 * Get or create the singleton Redis client.
 */
export function getRedisClient(): Redis {
  if (redisClient) {
    return redisClient;
  }

  const host = process.env["REDIS_HOST"] ?? "localhost";
  const port = parseInt(process.env["REDIS_PORT"] ?? "6379", 10);
  const password = process.env["REDIS_PASSWORD"] || undefined;

  redisClient = new Redis({
    host,
    port,
    password,
    maxRetriesPerRequest: null, // Required for BullMQ
    enableReadyCheck: true,
    retryStrategy(times) {
      const delay = Math.min(times * 200, 5000);
      logger.warn(`Redis reconnecting... attempt ${times}, delay ${delay}ms`);
      return delay;
    },
  });

  redisClient.on("connect", () => {
    logger.info("✅ Redis connected");
  });

  redisClient.on("error", (err) => {
    logger.error("❌ Redis error", { error: err.message });
  });

  redisClient.on("close", () => {
    logger.warn("Redis connection closed");
  });

  return redisClient;
}

/**
 * Disconnect Redis client gracefully.
 */
export async function disconnectRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
    logger.info("Redis disconnected");
  }
}
