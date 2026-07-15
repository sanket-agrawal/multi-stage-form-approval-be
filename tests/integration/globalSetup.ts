import { execSync } from "child_process";

/**
 * Global setup for integration tests.
 *
 * Runs Prisma migrations on the test database before any tests execute.
 * Requires DATABASE_URL_TEST environment variable to be set.
 */
export default async function globalSetup(): Promise<void> {
  const testDbUrl = process.env["DATABASE_URL_TEST"];

  if (!testDbUrl) {
    throw new Error(
      "DATABASE_URL_TEST environment variable is required for integration tests.\n" +
      "Set it to a separate test database, e.g.:\n" +
      "  DATABASE_URL_TEST=postgresql://postgres:postgres@localhost:5432/form_approval_test",
    );
  }

  console.log("\n🔧 Running Prisma migrations on test database...\n");

  try {
    execSync("npx prisma migrate deploy", {
      env: { ...process.env, DATABASE_URL: testDbUrl },
      cwd: process.cwd(),
      stdio: "inherit",
    });

    console.log("✅ Test database migrations complete.\n");
  } catch (error) {
    console.error("❌ Failed to run migrations on test database:", error);
    throw error;
  }
}
