import "dotenv/config";
import { createApp } from "./app";
import { logger } from "@/shared/utils/logger";
import { env } from "@/config";
import { connectDatabase, disconnectDatabase } from "@/infra/prisma";
import { disconnectRedis } from "@/infra/redis";
import { shutdownBullMQ } from "@/infra/bullmq";
import { startEmailWorker } from "@/infra/email/emailWorker";
import { startNotificationWorker } from "@/infra/notifications/notificationWorker";
import { startReminderWorker } from "@/infra/bullmq/workers/reminderWorker";
import { startBillingWorker } from "@/infra/bullmq/workers/billingWorker";
import { mountBullBoard } from "@/infra/bullmq/bullBoard";

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
async function bootstrap(): Promise<void> {
  // Env is validated when imported from @/config

  // Connect to database
  await connectDatabase();

  // Start BullMQ workers
  startEmailWorker();
  startNotificationWorker();
  startReminderWorker();
  startBillingWorker();

  // Create and start Express
  const app = createApp();

  // Mount Bull Board UI at /admin/queues (SUPER_ADMIN only)
  mountBullBoard(app);

  const server = app.listen(env.PORT, env.HOST, () => {
    logger.info(`🚀 Server running on http://${env.HOST}:${env.PORT}`);
    logger.info(`📌 Environment: ${env.NODE_ENV}`);
    logger.info(`📊 Bull Board: http://${env.HOST}:${env.PORT}/admin/queues`);
  });

  // ---------------------------------------------------------------------------
  // Graceful Shutdown
  // ---------------------------------------------------------------------------
  const shutdown = async (signal: string) => {
    logger.info(`${signal} received — shutting down gracefully...`);

    server.close(async () => {
      logger.info("HTTP server closed");

      try {
        await shutdownBullMQ();
        await disconnectRedis();
        await disconnectDatabase();
        logger.info("All connections closed. Goodbye.");
        process.exit(0);
      } catch (error) {
        logger.error("Error during shutdown", { error });
        process.exit(1);
      }
    });

    // Force exit after 30 seconds
    setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 30_000);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  // ---------------------------------------------------------------------------
  // Unhandled rejection / exception safety net
  // ---------------------------------------------------------------------------
  process.on("unhandledRejection", (reason: unknown) => {
    logger.error("Unhandled Rejection", {
      error: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });

  process.on("uncaughtException", (error: Error) => {
    logger.error("Uncaught Exception", { error: error.message, stack: error.stack });
    process.exit(1);
  });
}

bootstrap().catch((error) => {
  logger.error("Failed to start server", { error });
  process.exit(1);
});
