import { spawnSync } from "node:child_process";
import "dotenv/config";

const run = spawnSync(process.env.CATALOG_PYTHON || "python",
  ["-B", "scripts/course_discovery.py", "build"], { stdio: "inherit", windowsHide: true });
if (run.error) console.error(run.error.message);
process.exitCode = run.status ?? 1;
