import { readFile } from "fs/promises";
import path from "path";
import { pool } from "../src/db/pool";

async function main(): Promise<void> {
  const migrations = [
    "001_bot_control_state.sql",
    "003_bot_runtime_settings.sql",
    "008_gemini_control.sql",
    "009_gemini_display_limits.sql"
  ];

  for (const migration of migrations) {
    const migrationPath = path.resolve(process.cwd(), "src/db/migrations", migration);
    const sql = await readFile(migrationPath, "utf8");
    await pool.query(sql);
  }

  console.log("Bot-control migration completed");
}

void main()
  .catch((error) => {
    console.error("Bot-control migration failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
