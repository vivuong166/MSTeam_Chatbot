import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
const root = process.cwd();
const directory = path.join(root, "excel");
const csvPath = path.join(root, "courses.20261026 1.csv");

export type ProgramReference = { name: string; file: string; version: string | null };
export type ProgramOccurrence = {
  courseCode: string;
  originalCourseCode: string;
  courseName: string;
  programName: string;
  moduleName: string;
  classification: string;
  credits: string;
  duration: string;
  condition: string;
  standardSemester: string;
  teachingSemester: string;
  source: { file: string; sheet: string; row: number; version: string | null };
};

export type ProgramCatalog = {
  importedAt: string;
  programs: ProgramReference[];
  records: ProgramOccurrence[];
  report: {
    courseRows: number;
    uniqueCourseCodes: number;
    csvSource: string;
    missingFromCsv: string[];
    missingFields: Record<string, number>;
    differentValues: Array<{ courseCode: string; field: string; excel: string; csv: string; source: ProgramOccurrence["source"] }>;
    invalidTeachingSemesters: Array<{ courseCode: string; value: string; source: ProgramOccurrence["source"] }>;
    emptyConditionsWithCsv: Array<{ courseCode: string; csvCondition: string; source: ProgramOccurrence["source"] }>;
    repeatedInWorkbook: Array<{ file: string; courseCode: string; occurrences: ProgramOccurrence["source"][] }>;
    workbooks: Array<{ file: string; headerRow: number; headers: string[]; optionalMissing: string[] }>;
  };
};

let cached: { signature: string; catalog: ProgramCatalog } | undefined;
let inFlight: Promise<ProgramCatalog> | undefined;

async function sourceSignature(): Promise<string> {
  const files = (await readdir(directory)).filter(name => /\.xlsx$/i.test(name)).sort();
  if (!files.length) throw new Error("No program workbooks available");
  const paths = [...files.map(name => path.join(directory, name)), csvPath];
  const details = await Promise.all(paths.map(async file => {
    const info = await stat(file);
    return [file, info.size, info.mtimeMs];
  }));
  return JSON.stringify(details);
}

/** Read only; reuse loaded data until a workbook or the CSV is changed. */
export async function loadProgramCatalog(): Promise<ProgramCatalog> {
  const signature = await sourceSignature();
  if (cached?.signature === signature) return cached.catalog;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const { stdout } = await execute(process.env.CATALOG_PYTHON || "python", [
      "-B", path.join(root, "scripts", "program_catalog.py")
    ], { timeout: 15000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8", windowsHide: true });
    const parsed = JSON.parse(stdout) as ProgramCatalog;
    if (!Array.isArray(parsed.records) || !Array.isArray(parsed.programs) || !parsed.report)
      throw new Error("Invalid program catalog response");
    const after = await sourceSignature();
    if (signature !== after) throw new Error("Program sources changed while loading; retry lookup");
    cached = { signature, catalog: parsed };
    return parsed;
  })();
  try { return await inFlight; } finally { inFlight = undefined; }
}

export function normalizeProgramText(value: string): string {
  return value.toLocaleLowerCase("vi-VN").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

/** Return all matching programs; callers must resolve ambiguity explicitly. */
export function findPrograms(catalog: ProgramCatalog, query: string): ProgramReference[] {
  const text = normalizeProgramText(query);
  if (!text) return [];
  const version = text.match(/\bv\d{4}\b/)?.[0];
  const name = text.replace(/\bv\d{4}\b/g, "").trim();
  if (!name) return [];
  return catalog.programs.filter(program =>
    (!version || program.version?.toLowerCase() === version) &&
    normalizeProgramText(program.name).includes(name));
}

export function findProgramCourses(
  catalog: ProgramCatalog,
  criteria: { courseCode?: string; program?: ProgramReference; moduleQuery?: string }
): ProgramOccurrence[] {
  const code = criteria.courseCode?.trim().toUpperCase();
  const moduleName = normalizeProgramText(criteria.moduleQuery || "");
  return catalog.records.filter(record =>
    (!code || record.courseCode === code) &&
    (!criteria.program || record.source.file === criteria.program.file &&
      record.programName === criteria.program.name && record.source.version === criteria.program.version) &&
    (!moduleName || normalizeProgramText(record.moduleName).includes(moduleName)));
}
