// Applies one migration file to the linked project through the Supabase Management API,
// in a single transaction, and records it in supabase_migrations when that table exists.
// Usage: bun scripts/apply-migration.ts supabase/migrations/<file>.sql
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { runSql } from "./lib/env.ts";

const file = process.argv[2];
if (!file) {
  console.error("Usage: bun scripts/apply-migration.ts <fichier.sql>");
  process.exit(1);
}
const version = basename(file).split("_")[0] as string;
const name = basename(file, ".sql").slice(version.length + 1);
const sql = readFileSync(file, "utf8");

const [hasTable] = await runSql<{ exists: boolean }>(
  "select to_regclass('supabase_migrations.schema_migrations') is not null as exists",
);
const record = hasTable?.exists
  ? `insert into supabase_migrations.schema_migrations (version, name) values ('${version}', '${name.replace(/'/g, "''")}') on conflict do nothing;`
  : "";

await runSql(`begin;\n${sql}\n${record}\ncommit;`);
console.log(
  `Migration appliquée : ${basename(file)}${record ? " (enregistrée dans supabase_migrations)" : ""}`,
);
