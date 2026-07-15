/**
 * Global teardown for integration tests.
 * Cleanup after all integration test suites have completed.
 */
export default async function globalTeardown(): Promise<void> {
  console.log("\n🧹 Integration test teardown complete.\n");
}
