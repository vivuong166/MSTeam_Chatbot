import { findProgramCourses, findPrograms, loadProgramCatalog, normalizeProgramText,
  type ProgramCatalog } from "./programCatalog";
import { moduleQuery, programQuery } from "./programReply";
import type { ProgramSelection } from "../repositories/conversationContextRepository";
import { AppError } from "../utils/appError";

export type ProgramScope =
  | { kind: "all"; label: string }
  | { kind: "clarify"; reply: string }
  | { kind: "selected"; label: string; destinationCodes: Set<string>; selection: ProgramSelection };

async function readCatalog(load: () => Promise<ProgramCatalog>): Promise<ProgramCatalog> {
  try { return await load(); }
  catch { throw new AppError(503, "PROGRAM_DATA_UNAVAILABLE", "Mình chưa đọc được dữ liệu chương trình. Bạn vui lòng thử lại sau."); }
}

function selectionScope(catalog: ProgramCatalog, selection: ProgramSelection): ProgramScope {
  const program = catalog.programs.find(item => item.name === selection.name && item.file === selection.file && item.version === selection.version);
  if (!program) return { kind: "clarify", reply: "Chương trình đã chọn không còn trong nguồn hiện tại. Bạn chọn lại chương trình và phiên bản nhé." };
  let rows = findProgramCourses(catalog, { program });
  if (selection.moduleName) {
    rows = rows.filter(row => normalizeProgramText(row.moduleName) === normalizeProgramText(selection.moduleName!));
    if (!rows.length) return { kind: "clarify", reply: "Module đã chọn không còn trong nguồn hiện tại. Bạn chọn lại module nhé." };
  }
  return { kind: "selected", selection, destinationCodes: new Set(rows.map(row => row.courseCode)),
    label: `${program.name} (${program.version || "chưa rõ phiên bản"}; ${program.file})` +
      (selection.moduleName ? `, module ${selection.moduleName}` : "") };
}

/** Revalidate stored source identifiers whenever a remembered filter is used. */
export async function resolveSavedProgramScope(
  selection: ProgramSelection, load: () => Promise<ProgramCatalog> = loadProgramCatalog
): Promise<ProgramScope> {
  return selectionScope(await readCatalog(load), selection);
}

/** For an explicit selection, an exact source name resolves a substring match. */
export async function resolveProgramSelection(
  question: string, load: () => Promise<ProgramCatalog> = loadProgramCatalog
): Promise<ProgramScope> {
  const catalog = await readCatalog(load);
  const query = programQuery(question);
  if (query) {
    const name = normalizeProgramText(query).replace(/\bv\d{4}\b/g, "").trim();
    const exact = findPrograms(catalog, query).filter(program => normalizeProgramText(program.name) === name);
    if (exact.length === 1) {
      const program = exact[0];
      const selected = { name: program.name, file: program.file, version: program.version };
      const module = moduleQuery(question);
      return module ? resolveModuleSelection(selected, module, async () => catalog) : selectionScope(catalog, selected);
    }
  }
  return resolveProgramScope(question, async () => catalog);
}

export async function resolveModuleSelection(
  selection: ProgramSelection, query: string, load: () => Promise<ProgramCatalog> = loadProgramCatalog
): Promise<ProgramScope> {
  const catalog = await readCatalog(load);
  const programOnly = selectionScope(catalog, { name: selection.name, file: selection.file, version: selection.version });
  if (programOnly.kind !== "selected") return programOnly;
  const modules = [...new Set(catalog.records.filter(row => row.source.file === selection.file &&
    row.programName === selection.name && row.source.version === selection.version).map(row => row.moduleName))];
  const normalized = normalizeProgramText(query);
  const matches = normalized ? modules.filter(name => normalizeProgramText(name).includes(normalized)) : modules;
  if (matches.length !== 1) return { kind: "clarify", reply: [matches.length
    ? "Bạn chọn một module cụ thể:" : "Không tìm thấy module; các module trong chương trình:",
    ...(matches.length ? matches : modules).map(name => `- ${name}`)].join("\n") };
  return selectionScope(catalog, { name: selection.name, file: selection.file, version: selection.version, moduleName: matches[0] });
}

/** Resolve a stated filter, never infer a student's program or module. */
export async function resolveProgramScope(
  question: string,
  load: () => Promise<ProgramCatalog> = loadProgramCatalog
): Promise<ProgramScope> {
  const normalized = normalizeProgramText(question);
  if (!/\b(?:chuong trinh|module|mo dun|khoi kien thuc)\b/.test(normalized)) {
    return { kind: "all", label: "toàn bộ snapshot CSV" };
  }
  const catalog = await readCatalog(load);
  const query = programQuery(question), module = moduleQuery(question);
  const programs = query ? findPrograms(catalog, query) : [];
  if (programs.length !== 1) {
    const choices = programs.length ? programs : catalog.programs;
    return { kind: "clarify", reply: ["Bạn chọn chương trình và phiên bản cụ thể để lọc:",
      ...choices.map(p => `- ${p.name} (${p.version || "chưa rõ phiên bản"}; ${p.file})`)].join("\n") };
  }
  const program = programs[0];
  let moduleName: string | undefined;
  if (module) {
    const modules = [...new Set(findProgramCourses(catalog, { program }).map(r => r.moduleName))]
      .filter(name => normalizeProgramText(name).includes(module));
    if (modules.length !== 1) return { kind: "clarify", reply: modules.length
      ? `Có nhiều module phù hợp; bạn chọn cụ thể: ${modules.join("; ")}.`
      : "Không tìm thấy module trong workbook của chương trình đã chọn; bạn kiểm tra lại tên module nhé." };
    moduleName = modules[0];
  } else if (/\b(?:module|mo dun|khoi kien thuc)\b/.test(normalized)) {
    return { kind: "clarify", reply: "Bạn cho mình tên module cụ thể để lọc kết quả nhé." };
  }
  return selectionScope(catalog, { name: program.name, file: program.file, version: program.version, ...(moduleName ? { moduleName } : {}) });
}
