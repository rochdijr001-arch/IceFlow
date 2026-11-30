// Deletes all test data: rows named "TEST …"/"E2E …", everything done by @iceflow.test accounts,
// users created by the e2e tests, plus the related history and audit rows.
// Keeps the 5 test accounts unless --accounts is passed. Never touches other accounts or data.
// Usage: bun scripts/cleanup-test-data.ts [--accounts]
//
// The deletion runs in the database function public._e2e_cleanup (migration 20261201091000),
// callable only with the service role key; history-protection triggers are disabled only
// inside that transaction.
import { serviceClient } from "./lib/env.ts";

export async function cleanupTestData({ deleteAccounts = false } = {}) {
  const sb = serviceClient();
  const { data, error } = await sb.rpc("_e2e_cleanup", { p_delete_accounts: deleteAccounts });
  if (error) {
    if (/Could not find the function/i.test(error.message)) {
      throw new Error(
        "La fonction _e2e_cleanup est absente : appliquez supabase/migrations/20261201091000_e2e_cleanup.sql.",
      );
    }
    throw new Error(`Nettoyage : ${error.message}`);
  }
  // Profiles are gone; remove the matching auth accounts (users created by the tests)
  const ids = (data ?? []) as string[];
  for (const id of ids) {
    const { error: e } = await sb.auth.admin.deleteUser(id);
    if (e && !/not found/i.test(e.message)) throw new Error(`Compte ${id} : ${e.message}`);
  }
  return { deletedUsers: ids.length };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/cleanup-test-data.ts")) {
  cleanupTestData({ deleteAccounts: process.argv.includes("--accounts") })
    .then((r) =>
      console.log(`Données de test supprimées (${r.deletedUsers} compte(s) e2e supprimé(s)).`),
    )
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
