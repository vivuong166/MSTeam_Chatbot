import { readFile } from "fs/promises";
import path from "path";
import { pool } from "../src/db/pool";

async function main(): Promise<void> {
  const filename = path.resolve(process.cwd(), "src/db/migrations/005_conversation_context.sql");
  await pool.query(await readFile(filename, "utf8"));
  console.log("Conversation context migration completed");
}

void main().catch(() => {
  console.error("Conversation context migration failed; check the database and previous migrations");
  process.exitCode = 1;
}).finally(async () => { await pool.end(); });
