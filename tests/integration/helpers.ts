import { PrismaClient } from "@prisma/client";

/**
 * Shared Prisma client for integration tests.
 * Uses DATABASE_URL_TEST to connect to an isolated test database.
 */
const testDbUrl = process.env["DATABASE_URL_TEST"];

if (!testDbUrl) {
  throw new Error("DATABASE_URL_TEST is required for integration tests");
}

export const testPrisma = new PrismaClient({
  datasources: {
    db: { url: testDbUrl },
  },
});

/**
 * Table names in dependency-safe truncation order (children first).
 * Must match the Prisma schema @@map values.
 */
const TABLE_NAMES = [
  "dead_letter_logs",
  "notification_logs",
  "form_audit_logs",
  "attachments",
  "approval_logs",
  "approvals",
  "submissions",
  "approval_steps",
  "approval_stages",
  "forms",
  "refresh_tokens",
  "invites",
  "subscriptions",
  "users",
  "companies",
];

/**
 * Truncate all tables in the test database.
 * Uses TRUNCATE CASCADE for safety.
 * Call between each test to ensure isolation.
 */
export async function truncateTables(): Promise<void> {
  const tableList = TABLE_NAMES.map((t) => `"${t}"`).join(", ");
  await testPrisma.$executeRawUnsafe(`TRUNCATE TABLE ${tableList} CASCADE`);
}

/**
 * Connect the test Prisma client.
 */
export async function connectTestDb(): Promise<void> {
  await testPrisma.$connect();
}

/**
 * Disconnect the test Prisma client.
 */
export async function disconnectTestDb(): Promise<void> {
  await testPrisma.$disconnect();
}
