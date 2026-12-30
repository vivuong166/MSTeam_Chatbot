/** Run a few real /ai/reply cases in an isolated, disposable local database. */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { Pool } from "pg";

const migrations = ["001_bot_control_state.sql", "002_conversations_and_interactions.sql",
  "003_bot_runtime_settings.sql", "004_local_identity_scope.sql", "005_conversation_context.sql"];

function sourceUrl(): URL {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is required");
  const url = new URL(raw);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname.toLowerCase())) {
    throw new Error("Phase 8 smoke requires local PostgreSQL");
  }
  return url;
}

async function waitForApi(port: number, child: ChildProcess): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (child.exitCode !== null) throw new Error("Isolated API exited before health check");
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch { /* server is still starting */ }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error("Isolated API did not become healthy");
}

async function runChild(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd: process.cwd(), env, stdio: "inherit", windowsHide: true });
    child.once("error", reject);
    child.once("exit", code => code === 0 ? resolve() : reject(new Error(`Phase 8 runner exited with ${code}`)));
  });
}

async function freeLocalPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const listener = createServer();
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      const port = typeof address === "object" && address ? address.port : 0;
      listener.close(() => port ? resolve(port) : reject(new Error("No free local port")));
    });
  });
}

async function main(): Promise<void> {
  const planMode = process.argv[2] === "--plan";
  const ids = planMode ? "" : process.argv[2] || "F01,R10,H30";
  const planSize = process.argv[3];
  const tokenBudget = Number(process.argv[4] || "50000");
  if (planMode && (!["smoke", "full"].includes(planSize) || !Number.isInteger(tokenBudget) || tokenBudget < 0))
    throw new Error("Use --plan smoke|full [nonnegative-token-budget]");
  if (!planMode && !/^[A-Z]\d{2}(?:,[A-Z]\d{2}){0,7}$/.test(ids)) throw new Error("Pass 1–8 comma-separated case IDs");
  const base = sourceUrl();
  const databaseName = `phase8_test_${randomBytes(6).toString("hex")}`;
  const testUrl = new URL(base);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Pool({ connectionString: base.toString() });
  let testPool: Pool | undefined;
  let server: ChildProcess | undefined;
  let created = false;
  const port = await freeLocalPort();
  const output = path.resolve("build", `${planMode ? `chatbot-plan-${planSize}` : "phase8-smoke"}-${databaseName}.jsonl`);
  try {
    await admin.query(`CREATE DATABASE ${databaseName}`);
    created = true;
    testPool = new Pool({ connectionString: testUrl.toString() });
    for (const name of migrations) {
      const sql = await readFile(path.resolve("src/db/migrations", name), "utf8");
      await testPool.query(sql);
    }
    await mkdir(path.dirname(output), { recursive: true });
    const serverEnv = { ...process.env, DATABASE_URL: testUrl.toString(), PORT: String(port),
      AGENT_API_BASE_URL: `http://127.0.0.1:${port}`, AGENT_PUBLIC_BASE_URL: `http://127.0.0.1:${port}` };
    server = spawn(process.execPath, [path.resolve("dist/src/index.js")],
      { cwd: process.cwd(), env: serverEnv, stdio: "ignore", windowsHide: true });
    await waitForApi(port, server);
    const runnerArgs = planMode
      ? ["-B", "-X", "utf8", "scripts/chatbot_plan_eval.py", planSize, "--output", output,
        "--base-url", `http://127.0.0.1:${port}`, "--token-budget", String(tokenBudget)]
      : ["-B", "-X", "utf8", "scripts/phase8_run_local.py", "--ids", ids,
        "--output", output, "--base-url", `http://127.0.0.1:${port}`, "--test-database-confirmed"];
    await runChild("python", runnerArgs, serverEnv);
    const rawResults = (await readFile(output, "utf8")).trim();
    const lines = rawResults ? rawResults.split("\n").map(line => JSON.parse(line)) : [];
    for (const entry of lines) {
      const svgLink = typeof entry.actual_answer === "string" ? entry.actual_answer.match(/http:\/\/127\.0\.0\.1:\d+\/ai\/course-trees\/[a-f0-9-]+\.svg/)?.[0] : undefined;
      if (svgLink) {
        const link = new URL(svgLink);
        if (link.port === String(port)) {
          const response = await fetch(link);
          const svg = response.ok ? await response.text() : "";
          entry.tree_evidence = { http_status: response.status, contains_IT3283: svg.includes("IT3283"),
            contains_source_label: svg.includes("CSV") };
        }
      }
      if (typeof entry.request_id !== "string") continue;
      const result = await testPool.query<{ status: string; total_tokens: number; latency_ms: number }>(
        "SELECT status, total_tokens, latency_ms FROM chat_interactions WHERE request_id=$1", [entry.request_id]);
      if (result.rows[0]) {
        entry.technical_status = result.rows[0].status;
        entry.total_tokens = result.rows[0].total_tokens;
        entry.server_latency_ms = result.rows[0].latency_ms;
      }
    }
    await writeFile(output, lines.map(entry => JSON.stringify(entry)).join("\n") + "\n", "utf8");
    console.log(`Phase 8 responses saved to ${output}; review against the gold cases before marking pass/fail`);
  } finally {
    if (server && server.exitCode === null) server.kill();
    if (testPool) await testPool.end();
    if (created) await admin.query(`DROP DATABASE ${databaseName} WITH (FORCE)`);
    await admin.end();
  }
}

main().catch(error => { console.error("Phase 8 isolated smoke failed:", error instanceof Error ? error.message : "unknown");
  process.exitCode = 1; });
