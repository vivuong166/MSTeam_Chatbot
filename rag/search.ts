import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Evidence = { code: string; name: string; field: string; excerpt: string };
export type Discovery = { source: string; date: string; hits: Evidence[] };

export async function searchRelevant(query: string): Promise<Discovery> {
  const { stdout } = await run(process.env.CATALOG_PYTHON || "python",
    ["-B", "scripts/course_discovery.py", "search", "--", query],
    { timeout: 10000, encoding: "utf8", windowsHide: true });
  return JSON.parse(stdout);
}

export function renderExcerpts(result: Discovery): string {
  return ["Chưa thể tạo gợi ý đầy đủ. Các đoạn tra được trong " + result.source + " (" + result.date + "):",
    ...result.hits.map(hit => hit.code + " — " + hit.name + "\n" + hit.field + " (trích): “" + hit.excerpt + "”")
  ].join("\n\n");
}

// Model selects supported courses; identity and citations always come from catalog rows.
export function renderDiscovery(modelText: string, result: Discovery): string {
  const choices: unknown = JSON.parse(modelText.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ""));
  if (!Array.isArray(choices)) throw new Error("Expected recommendations array");
  const lines = ["Nguồn: " + result.source + " (" + result.date + ")."];
  const seen = new Set<string>();
  for (const choice of choices) {
    const hit = result.hits.find(row => row.code === choice?.code);
    if (!hit || seen.has(hit.code) || typeof choice.reason !== "string" || !choice.reason.trim()) {
      throw new Error("Invalid recommendation");
    }
    seen.add(hit.code);
    // The model can select from the source, but its free-form explanation is
    // not evidence for credits, prerequisites, other codes or course facts.
    lines.push(hit.code + " — " + hit.name + "\n" + hit.field + " (trích): “" + hit.excerpt + "”");
  }
  if (!choices.length) lines.push("Chưa đủ dữ liệu phù hợp để gợi ý môn. Bạn hãy mô tả kỹ năng cụ thể hơn.");
  return lines.join("\n\n");
}
