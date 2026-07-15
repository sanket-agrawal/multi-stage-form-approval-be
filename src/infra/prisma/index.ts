import { PrismaClient } from "@prisma/client";
import { logger } from "@/shared/utils/logger";

// ---------------------------------------------------------------------------
// Singleton Prisma client
// ---------------------------------------------------------------------------
const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: [
      { emit: "event", level: "query" },
      { emit: "event", level: "error" },
      { emit: "event", level: "warn" },
    ],
  });

// Forward Prisma logs to Winston
prisma.$on("query" as never, (e: { query: string; duration: number }) => {
  logger.debug("Prisma Query", { query: e.query, duration: `${e.duration}ms` });
});

prisma.$on("error" as never, (e: { message: string }) => {
  logger.error("Prisma Error", { error: e.message });
});

prisma.$on("warn" as never, (e: { message: string }) => {
  logger.warn("Prisma Warning", { warning: e.message });
});

// Prevent multiple instances in development (hot-reloading)
if (process.env["NODE_ENV"] !== "production") {
  globalForPrisma.prisma = prisma;
}

/**
 * Connect to the database. Call once at startup.
 */
export async function connectDatabase(): Promise<void> {
  try {
    await prisma.$connect();
    logger.info("✅ Database connected");
  } catch (error) {
    logger.error("❌ Database connection failed", { error });
    process.exit(1);
  }
}

/**
 * Disconnect from the database. Call on graceful shutdown.
 */
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  logger.info("Database disconnected");
}
