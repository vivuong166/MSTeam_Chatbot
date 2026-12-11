import { readFile } from "fs/promises";
import path from "path";
import { pool } from "../src/db/pool";

async function main(): Promise<void> {
  const migrationPath = path.resolve(process.cwd(), "src/db/migrations/004_local_identity_scope.sql");
  await pool.query(await readFile(migrationPath, "utf8"));
  console.log("Local identity scope migration completed; legacy data was not reassigned");
}

void main().catch(() => {
  console.error("Local identity scope migration failed; verify the database and run previous migrations first");
  process.exitCode = 1;
}).finally(async () => { await pool.end(); });
