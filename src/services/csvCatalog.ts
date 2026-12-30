import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { AgentReply } from "../domain/agent";
import { logger } from "../utils/logger";
import { compactConditionLegend, describeCondition } from "./conditionFormatter";
import { parseCondition } from "./conditionParser";
import { conditionAlternatives } from "./conditionReasoning";
import { uniqueCourseNames } from "./conditionAdvice";

const snapshot = { file: "courses.20261026 1.csv", date: "2026-10-26" };
const sourceLabel = "Nguồn: CSV học phần ngày 26/10/2026.";
type Row = Record<string, string>;
type Result = { total: number; results: Row[] };
type Lookup = (query: string) => Promise<Result>;
const requiredColumns = ["Mã học phần", "Tên học phần", "Tên tiếng anh", "Số tín chỉ", "TC học phí", "Thời lượng", "Viện Quản lý", "Học phần điều kiện", "Mục tiêu", "Nội dung"];

// The snapshot uses quoted multiline values and escaped quotes. Reject malformed CSV
// instead of silently shifting academic fields to the wrong column.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, closed = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') { quoted = false; closed = true; }
      else field += ch;
    } else if (ch === '"') {
      if (field || closed) throw new Error("Malformed CSV quote");
      quoted = true;
    } else if (ch === "," || ch === "\n" || ch === "\r") {
      row.push(field.trim()); field = ""; closed = false;
      if (ch !== ",") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        rows.push(row); row = [];
      }
    } else {
      if (closed) throw new Error("Malformed CSV after quote");
      field += ch;
    }
  }
  if (quoted) throw new Error("Unclosed CSV quote");
  if (row.length || field || closed) { row.push(field.trim()); rows.push(row); }
  return rows;
}

function normalize(text: string): string {
  return text.toLocaleLowerCase("vi-VN").normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
}

export class CsvCatalog {
  private cached?: { key: string; rows: Row[] };
  private pending?: Promise<Row[]>;
  constructor(private readonly file = path.resolve(snapshot.file)) {}

  private async rows(): Promise<Row[]> {
    const before = await stat(this.file);
    const key = `${before.mtimeMs}:${before.size}`;
    if (this.cached?.key === key) return this.cached.rows;
    if (this.pending) return this.pending;
    this.pending = (async () => {
      const text = await readFile(this.file, "utf8");
      const after = await stat(this.file);
      if (`${after.mtimeMs}:${after.size}` !== key) throw new Error("CSV changed while reading");
      const records = parseCsv(text.replace(/^\uFEFF/, ""));
      const headers = records.shift();
      if (!headers || new Set(headers).size !== headers.length || requiredColumns.some(c => !headers.includes(c))) {
        throw new Error("Missing or duplicate CSV columns");
      }
      const rows = records.map(values => {
        if (values.length !== headers.length) throw new Error("Invalid CSV row length");
        const row = Object.fromEntries(headers.map((header, index) => [header, values[index]]));
        if (!row["Mã học phần"] || !row["Tên học phần"]) throw new Error("Course code or name missing");
        return row;
      });
      if (!rows.length) throw new Error("Empty CSV catalog");
      this.cached = { key, rows };
      return rows;
    })();
    try { return await this.pending; } finally { this.pending = undefined; }
  }

  async search(query: string): Promise<Result> {
    const q = normalize(query);
    const rows = await this.rows();
    if (!q) return { total: 0, results: [] };
    const ranked = rows.flatMap(row => {
      const code = normalize(row["Mã học phần"]), name = normalize(row["Tên học phần"]), en = normalize(row["Tên tiếng anh"]);
      const rank = q === code ? 0 : q === name || q === en ? 1
        : [code, name, en].some(value => value.startsWith(q)) ? 2
        : name.includes(q) || en.includes(q) ? 3 : 99;
      return rank === 99 ? [] : [{ row, rank }];
    }).sort((a, b) => a.rank - b.rank || a.row["Mã học phần"].localeCompare(b.row["Mã học phần"]));
    // An exact unique name is unambiguous even if partial names also match.
    const exactCodes = ranked.filter(item => item.rank === 0);
    const exactNames = ranked.filter(item => item.rank === 1);
    const selected = exactCodes.length ? exactCodes : exactNames.length === 1 ? exactNames : ranked;
    return { total: selected.length, results: selected.slice(0, 3).map(item => item.row) };
  }

  async searchExactName(query: string): Promise<Result> {
    const q = normalize(query);
    if (!q) return { total: 0, results: [] };
    const matches = (await this.rows()).filter(row =>
      normalize(row["Tên học phần"]) === q || normalize(row["Tên tiếng anh"]) === q);
    return { total: matches.length, results: matches.slice(0, 3) };
  }

  /** Return independent rows from the validated, cached snapshot. */
  async allRows(): Promise<Row[]> {
    return (await this.rows()).map(row => ({ ...row }));
  }
}

const catalog = new CsvCatalog();
const searchSnapshot: Lookup = query => catalog.search(query);
export async function getCsvCatalogRows(): Promise<Row[]> {
  return catalog.allRows();
}

const fieldPatterns: [string, RegExp][] = [
  ["TC học phí", /\b(?:(?:tin chi|tc)\s*(?:tinh\s*)?)?hoc phi\b/g],
  ["Số tín chỉ", /\b(?:tin chi|tc)(?:\s+hoc\s+tap)?\b/g],
  ["Học phần điều kiện", /\b(?:hoc phan dieu kien|dieu kien|tien quyet|hoc truoc)\b/g],
  ["Thời lượng", /\bthoi luong\b/g],
  ["Viện Quản lý", /\b(?:vien quan ly|vien nao|khoa nao)\b/g],
  ["Tên tiếng anh", /\bten tieng anh\b/g],
  ["Mục tiêu", /\bmuc tieu\b/g],
  ["Nội dung", /\b(?:noi dung|hoc gi)\b/g]
];

export function parseCatalogQuestion(text: string) {
  const folded = normalize(text);
  const codes = [...new Set(folded.match(/\b\d*[a-z]{2,10}\d{3,6}[a-z]?\b/g) || [])];
  const fields: string[] = [];
  let rest = folded;
  for (const [field, pattern] of fieldPatterns) {
    const remaining = rest.replace(pattern, " ");
    if (remaining !== rest) fields.push(field);
    rest = remaining;
  }
  const name = rest.replace(/[?!.,:;]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(?:(?:cho (?:minh|em|toi) (?:hoi|biet)|hoc phan|mon (?:nay|do|ay)|the con|vay con|cua|mon|con|so|va)\b\s*)+/, "")
    .replace(/(?:\s*\b(?:bao nhieu|may|thi sao|la gi|nay|vay|a|nhi|la|co|so|va))+$/, "").trim();
  const term = codes[0] || (fields.length ? name : text.trim());
  return { term, fields, codes, followUp: fields.length > 0 && !term };
}

function formatConditionAlternatives(raw: string, names: ReadonlyMap<string, string>): string[] {
  const parsed = parseCondition(raw);
  if (!parsed.ok) return [];
  const expanded = conditionAlternatives(parsed.expression);
  if (!expanded.ok || expanded.alternatives.length < 2) return [];
  const label = { prior: "học trước", prerequisite: "học và đạt trước", concurrent: "học trước hoặc cùng kỳ" } as const;
  return ["Bạn cần đáp ứng một trong các trường hợp sau (các trường hợp là lựa chọn HOẶC):", ...expanded.alternatives.map((items, index) =>
    `- Trường hợp ${index + 1}: ${items.map(item => `${item.code}${names.has(item.code) ? ` — ${names.get(item.code)}` : ""} (${label[item.relation]})`).join(" VÀ ")}.`)];
}

function formatResult(query: string, { total, results }: Result, fields: string[], names: ReadonlyMap<string, string>): string {
  if (!total) return `Chưa tìm thấy học phần ${query} trong bản CSV này.`;
  const row = results[0];
  if (total === 1) {
    if (fields.length === 1 && ["TC học phí", "Số tín chỉ"].includes(fields[0]) && row[fields[0]]) {
      const unit = fields[0] === "TC học phí" ? "tín chỉ học phí" : "tín chỉ học tập";
      return `${row["Mã học phần"]} — ${row["Tên học phần"]} có ${row[fields[0]]} ${unit}.`;
    }
    const selectedFields = fields.length ? fields : ["Số tín chỉ", "Viện Quản lý", "Học phần điều kiện"];
    const options = selectedFields.includes("Học phần điều kiện") && row["Học phần điều kiện"]
      ? formatConditionAlternatives(row["Học phần điều kiện"], names) : [];
    return [
      `${row["Mã học phần"]} — ${row["Tên học phần"]}`,
      ...options,
      ...selectedFields.map(field => `${field}: ${row[field] || "Chưa có thông tin trong CSV"}`),
      ...(selectedFields.includes("Học phần điều kiện") && row["Học phần điều kiện"]
        ? [...(options.length ? [] : [`Diễn giải: ${describeCondition(row["Học phần điều kiện"], true)}`]), compactConditionLegend]
        : [])
    ].join("\n");
  }
  if (results.every(item => item["Mã học phần"].toUpperCase() === query.toUpperCase())) {
    return `Mã ${query.toUpperCase()} xuất hiện nhiều lần trong CSV; cần kiểm tra dữ liệu nguồn trước khi trả lời.`;
  }
  return [`Tìm thấy ${total} học phần. Bạn chọn mã môn để xem chi tiết.`, ...results.map(item => `${item["Mã học phần"]} — ${item["Tên học phần"]}`)].join("\n");
}

export async function replyFromCsv(query: string, lookup: Lookup = searchSnapshot, previousCode?: string): Promise<AgentReply> {
  const base = { intent: "course_search", toolUsed: "csv_catalog" } as const;
  if (!query) return { ...base, toolUsed: "none", reply: `${sourceLabel}\nGửi /csv <mã hoặc tên học phần>, ví dụ /csv 1DL242.`, audit: { status: "success" } };
  try {
    const question = parseCatalogQuestion(query);
    const terms = question.codes.length ? question.codes : [question.term || previousCode || ""];
    if (!terms[0]) return { ...base, toolUsed: "none", reply: "Bạn muốn tra học phần nào? Cho mình mã hoặc tên môn nhé." };
    const results = await Promise.all(terms.map(async term => {
      let result = await lookup(term);
      if (question.codes.length || previousCode) {
        const exact = result.results.filter(row => row["Mã học phần"].toUpperCase() === term.toUpperCase());
        const total = exact.length > 1 && exact.length === result.results.length
          ? result.total : exact.length;
        result = { total, results: exact };
      }
      return result;
    }));
    const singleCode = terms.length === 1 && results[0].total === 1 ? results[0].results[0]["Mã học phần"] : null;
    const needsNames = lookup === searchSnapshot && (!question.fields.length || question.fields.includes("Học phần điều kiện")) &&
      results.some(result => result.total === 1 && Boolean(result.results[0]?.["Học phần điều kiện"]));
    const names = needsNames ? uniqueCourseNames(await getCsvCatalogRows()) : new Map<string, string>();
    return { ...base, reply: [...results.map((result, i) => formatResult(terms[i], result, question.fields, names)), sourceLabel].join("\n\n"),
      audit: { status: "success", toolRequest: { query, terms, fields: question.fields },
        toolResponseSummary: { ...snapshot, total: results.reduce((n, r) => n + r.total, 0), courseCode: singleCode,
          candidates: terms.length === 1 ? [...new Set(results[0].results.map(row => row["Mã học phần"].toUpperCase()))].slice(0, 3) : [] } } };
  } catch (error) {
    logger.warn("CSV catalog lookup failed: " + ((error as NodeJS.ErrnoException)?.code || "CATALOG_ERROR"));
    return { ...base, reply: sourceLabel + "\nChưa đọc được catalog CSV. Bạn vui lòng thử lại sau.",
      audit: { status: "tool_error", toolRequest: { query }, toolResponseSummary: snapshot } };
  }
}

// A bare name is looked up only on exact catalog-name match. An unrecognized
// sentence remains a clarification, rather than being guessed as a course.
export async function replyForExactCourseName(text: string): Promise<AgentReply | undefined> {
  const candidate = text.trim().replace(/[?!.,:;]+$/g, "")
    .replace(/^(?:môn|học phần|cho (?:em|mình|tôi) biết về)\s+/i, "").trim();
  if (!candidate) return undefined;
  try {
    const found = await catalog.searchExactName(candidate);
    if (!found.total) return undefined;
    return replyFromCsv(candidate, async () => found);
  } catch {
    return undefined;
  }
}
