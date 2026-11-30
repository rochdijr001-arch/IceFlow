import { cleanupTestData } from "../../scripts/cleanup-test-data.ts";
import { createTestUsersAndData, ensureTestAdmin } from "../../scripts/create-test-users.ts";
import { requireEnv } from "../../scripts/lib/env.ts";

// Start every run from a clean, known state: wipe leftovers, then (re)create the test accounts,
// the temporary test admin and the base data.
export default async function globalSetup() {
  requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  await cleanupTestData();
  await createTestUsersAndData();
  await ensureTestAdmin();
}
