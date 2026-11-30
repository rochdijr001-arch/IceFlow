import { cleanupTestData } from "../../scripts/cleanup-test-data.ts";
import { deactivateTestAdmin } from "../../scripts/create-test-users.ts";

// Leave the database clean after the run: test data and the temporary test admin are deleted,
// the 5 test accounts are kept. With KEEP_TEST_DATA=1 the data stays for debugging, but the
// test admin is still deactivated so no admin with a known password is left usable.
export default async function globalTeardown() {
  if (process.env["KEEP_TEST_DATA"] === "1") {
    await deactivateTestAdmin();
    return;
  }
  await cleanupTestData();
}
