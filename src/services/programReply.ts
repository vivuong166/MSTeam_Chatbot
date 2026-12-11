import type { AgentReply } from "../domain/agent";
import { findProgramCourses, findPrograms, loadProgramCatalog, normalizeProgramText,
  type ProgramCatalog } from "./programCatalog";
import { parseCatalogQuestion, replyFromCsv } from "./csvCatalog";
import type { ProgramSelection } from "../repositories/conversationContextRepository";

const PAGE_SIZE = 20;
const limitNotice = "Nhãn bắt buộc/tự chọn là nhãn trong module của nguồn, chưa xác minh nghĩa vụ cho từng sinh viên.";

export function programQuery(question: string): string | undefined {
  const normalized = normalizeProgramText(question);
  const match = normalized.match(/\bchuong trinh(?: dao tao)?\s+(.+)$/);
  if (!match) return undefined;
  const value = match[1]
    .replace(/\b(?:co mon|gom nhung mon|gom mon|bao gom|co hoc phan|co nhung mon|co bao nhieu mon)\b.*$/, "")
    .replace(/\b(?:module|mo dun|khoi kien thuc)\b.*$/, "")
    .replace(/\b(?:khong|nao|gi|cua em|cua toi|cua minh)\b.*$/, "")
    .replace(/\btrang\s+\d+\b.*$/, "")
    .replace(/\b(?:(?:qua|toi da)\s+)?(?:gian tiep|truc tiep|nhieu tang|\d+\s+tang)\b.*$/, "")
    .replace(/\b\d*[a-z]{2,10}\d{3,6}[a-z]?\b/g, "")
    .trim();
  return value || undefined;
}

export function moduleQuery(question: string): string | undefined {
  const text = normalizeProgramText(question);
  const match = text.match(/\b(?:module|mo dun|khoi kien thuc)\s+(.+?)(?=\s+(?:trong|cua|thuoc|co mon|gom|khong|trang|qua|toi da|gian tiep|truc tiep|nhieu tang|\d+\s+tang)\b|$)/);
  const value = match?.[1]?.trim();
  return value && !/^(?:nao|gi|cua em|cua toi|cua minh)$/.test(value) ? value : undefined;
}

/** Use only structured workbook rows; never derive course conditions from them. */
export async function replyFromPrograms(
  question: string, courseCodes: string[], load: () => Promise<ProgramCatalog> = loadProgramCatalog,
  selection?: ProgramSelection
): Promise<AgentReply> {
  const base = { intent: "course_search", toolUsed: "program_catalog" } as const;
  if (courseCodes.length > 1) return { ...base, toolUsed: "none", reply: "Bạn cho mình một mã học phần mỗi lần tra chương trình nhé." };
  try {
    const catalog = await load();
    const query = programQuery(question);
    const normalized = normalizeProgramText(question);
    const module = moduleQuery(question) || (selection?.moduleName && /\b(?:trong module|module (?:cua em|cua toi|da chon))\b/.test(normalized)
      ? selection.moduleName : undefined);
    const matched = query ? findPrograms(catalog, query) : selection ? catalog.programs.filter(program =>
      program.name === selection.name && program.file === selection.file && program.version === selection.version) : [];
    const code = courseCodes[0];
    if (query && matched.length !== 1) {
      const choices = matched.length ? matched : catalog.programs;
      const intro = matched.length ? "Có nhiều chương trình phù hợp. Bạn chọn cụ thể:" : "Không tìm thấy chương trình trong các workbook hiện có. Các chương trình có dữ liệu:";
      return { ...base, reply: [intro, ...choices.map(p => `- ${p.name} (${p.version || "chưa rõ phiên bản"}; ${p.file})`)].join("\n"),
        audit: { status: "success", toolRequest: { query, code }, toolResponseSummary: { matches: matched.length } } };
    }
    if (!query && selection && matched.length !== 1) return { ...base, toolUsed: "none",
      reply: "Chương trình đã chọn không còn trong nguồn hiện tại. Bạn chọn lại chương trình và phiên bản nhé." };
    const program = matched[0];
    if (module && !program) {
      return { ...base, reply: ["Bạn cho mình chương trình cụ thể để tra module nhé:", ...catalog.programs.map(p => `- ${p.name} (${p.version || "chưa rõ phiên bản"})`)].join("\n") };
    }
    if (!code && !program) {
      return { ...base, reply: ["Bạn muốn tra chương trình nào?", ...catalog.programs.map(p => `- ${p.name} (${p.version || "chưa rõ phiên bản"})`)].join("\n"),
        audit: { status: "success", toolRequest: { query, code }, toolResponseSummary: { programCount: catalog.programs.length } } };
    }
    let exactModule: string | undefined;
    if (module && program) {
      const possible = [...new Set(findProgramCourses(catalog, { program }).map(r => r.moduleName))]
        .filter(name => normalizeProgramText(name).includes(module));
      if (possible.length !== 1) {
        const intro = possible.length ? "Có nhiều module phù hợp. Bạn chọn cụ thể:" : "Không tìm thấy module trong chương trình đã chọn. Các module có dữ liệu:";
        const choices = possible.length ? possible : [...new Set(findProgramCourses(catalog, { program }).map(r => r.moduleName))];
        return { ...base, reply: [intro, ...choices.map(name => `- ${name}`)].join("\n") };
      }
      exactModule = possible[0];
    }
    const rows = findProgramCourses(catalog, { courseCode: code, program, moduleQuery: exactModule });
    if (!rows.length) return { ...base, reply: code
      ? `Không tìm thấy ${code} ${exactModule ? `trong module ${exactModule} của ` : "trong "}${program ? `workbook ${program.name} (${program.version || "chưa rõ phiên bản"})` : "các workbook hiện có"}. Điều này không kết luận về các chương trình khác của HUST.`
      : "Không tìm thấy học phần trong workbook chương trình đã chọn.",
      audit: { status: "success", toolRequest: { query, code }, toolResponseSummary: { total: 0 } } };
    const requestedPage = Number(normalizeProgramText(question).match(/\btrang\s+(\d+)\b/)?.[1] || 1);
    const pages = Math.ceil(rows.length / PAGE_SIZE);
    if (!Number.isSafeInteger(requestedPage) || requestedPage < 1 || requestedPage > pages)
      return { ...base, reply: `Danh sách có ${pages} trang. Bạn chọn trang từ 1 đến ${pages}.` };
    const shown = rows.slice((requestedPage - 1) * PAGE_SIZE, requestedPage * PAGE_SIZE);
    const lines = shown.map(r => `- ${r.courseCode} — ${r.courseName}; ${r.programName} (${r.source.version || "chưa rõ phiên bản"}); ${r.moduleName}; nhãn: ${r.classification || "thiếu"}. Nguồn: ${r.source.file}, ${r.source.sheet}!D${r.source.row}:K${r.source.row}.`);
    const intro = code ? `Các lần xuất hiện của ${code} trong nguồn đã nhập:` : `Học phần của ${program!.name} (${program!.version || "chưa rõ phiên bản"}):`;
    const csv = code && parseCatalogQuestion(question).fields.length ? await replyFromCsv(question) : undefined;
    return { ...base, reply: [intro, ...lines, ...(pages > 1 ? [`Trang ${requestedPage}/${pages}, ${rows.length} dòng; thêm “trang ${requestedPage === pages ? 1 : requestedPage + 1}” để xem trang khác.`] : []), limitNotice, ...(csv ? [csv.reply] : [])].join("\n"),
      audit: { status: csv?.audit?.status === "tool_error" ? "tool_error" : "success", toolRequest: { query, module, code, page: requestedPage },
        toolResponseSummary: { total: rows.length, programs: [...new Set(rows.map(r => r.source.file))], page: requestedPage, csvStatus: csv?.audit?.status } } };
  } catch {
    return { ...base, reply: "Mình chưa đọc được dữ liệu chương trình. Bạn vui lòng thử lại sau.",
      audit: { status: "tool_error", toolRequest: { question, courseCodes } } };
  }
}
