import { execFile } from "child_process";
import { readFile } from "fs/promises";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);
const root = process.cwd();
const extensions = new Set([".ts", ".md", ".json", ".sql", ".yml", ".yaml", ".env"]);
const sensitiveAssignments = /(?:GEMINI_API_KEY|ADMIN_API_KEY|DB_PASSWORD)\s*=\s*([^\s#`"']+)/gi;
const knownSecretPatterns = [
  { name: "Google API key", pattern: /AIza[0-9A-Za-z_-]{20,}/g },
  { name: "OpenAI-style API key", pattern: /sk-[0-9A-Za-z_-]{20,}/g },
  { name: "Database URI with a non-placeholder password", pattern: /postgres(?:ql)?:\/\/[^:\s]+:(?!your_password|password|PASSWORD)[^@\s]+@/gi }
];

function isPlaceholder(value: string): boolean {
  const normalized = value.toLocaleLowerCase("en-US");
  return ["replace", "your", "example", "placeholder", "change", "thay_bang", "giá_trị", "gia_tri", "password"].some(
    (marker) => normalized.includes(marker)
  );
}

function linesWithMatches(content: string, pattern: RegExp): number[] {
  const matches: number[] = [];
  for (const match of content.matchAll(pattern)) {
    matches.push(content.slice(0, match.index).split("\n").length);
  }
  return matches;
}

async function projectFiles(): Promise<string[]> {
  const { stdout } = await execFileAsync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root });
  return stdout.split(/\r?\n/).filter(Boolean).filter((file) => {
    const extension = path.extname(file);
    return extensions.has(extension) || path.basename(file) === ".env";
  });
}

async function main(): Promise<void> {
  const findings: string[] = [];
  const files = await projectFiles();
  if (files.includes(".env")) {
    findings.push(".env is tracked by Git");
  }

  for (const file of files) {
    if (file === ".env") {
      continue;
    }
    const fullPath = path.resolve(root, file);
    let content: string;
    try {
      content = await readFile(fullPath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        continue;
      }
      throw error;
    }

    for (const definition of knownSecretPatterns) {
      for (const line of linesWithMatches(content, definition.pattern)) {
        findings.push(`${file}:${line} (${definition.name})`);
      }
    }

    for (const match of content.matchAll(sensitiveAssignments)) {
      if (!isPlaceholder(match[1])) {
        const line = content.slice(0, match.index).split("\n").length;
        findings.push(`${file}:${line} (non-placeholder sensitive assignment)`);
      }
    }
  }

  if (findings.length > 0) {
    console.error("Potential secrets found (values are intentionally not printed):");
    for (const finding of findings) {
      console.error(`- ${finding}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log("Security check passed: no tracked or source-file secrets detected");
}

void main().catch((error) => {
  console.error("Security check failed", error);
  process.exitCode = 1;
});
