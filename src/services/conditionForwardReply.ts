import type { AgentReply } from "../domain/agent";
import { describeConditionNode } from "./conditionFormatter";
import { queryConditionGraph, type GraphEdge } from "./conditionGraph";
import { findConditionMentions } from "./conditionReferences";
import { normalizeProgramText } from "./programCatalog";
import { resolveProgramScope, type ProgramScope } from "./programScope";

const PAGE_SIZE = 10;

/** Only intercept explicit requests for a multi-level forward condition lookup. */
export function isForwardConditionGraphQuestion(question: string): boolean {
  const normalized = normalizeProgramText(question);
  return /\b(?:gian tiep|nhieu tang|\d+\s+tang|chuoi quan he|duong di|truyen tiep)\b/.test(normalized) &&
    /\b(?:dieu kien|tien quyet|song hanh|hoc truoc|truoc|can hoc|phu thuoc)\b/.test(normalized);
}

export async function replyFromForwardConditionGraph(question: string, codes: string[], scopeOverride?: ProgramScope): Promise<AgentReply> {
  const base = { intent: "course_search", toolUsed: "csv_catalog" } as const;
  if (codes.length !== 1) return { ...base, toolUsed: "none", reply: "Bạn cho mình đúng một mã học phần để tra điều kiện nhiều tầng nhé." };
  const normalized = normalizeProgramText(question);
  const requestedDepth = normalized.match(/\b(\d+)\s+tang\b/);
  const maxDepth = requestedDepth ? Number(requestedDepth[1]) : 3;
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 1 || maxDepth > 8) {
    return { ...base, toolUsed: "none", reply: "Bạn chọn độ sâu từ 1 đến 8 tầng để tra cứu nhé." };
  }
  const pageMatch = normalized.match(/\btrang\s+(\d+)\b/);
  if (/\btrang\b/.test(normalized) && !pageMatch) return { ...base, toolUsed: "none", reply: "Bạn cho mình số trang cần xem nhé." };
  const page = pageMatch ? Number(pageMatch[1]) : 1;
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return { ...base, toolUsed: "none", reply: "Số trang không hợp lệ." };
  try {
    const scope = scopeOverride ?? await resolveProgramScope(question);
    if (scope.kind === "clarify") return { ...base, toolUsed: "none", reply: scope.reply };
    if (scope.kind === "selected" && !scope.destinationCodes.has(codes[0])) {
      return { ...base, reply: `Không tìm thấy ${codes[0]} trong ${scope.label}. Bạn kiểm tra lại chương trình/module; kết quả này không loại trừ chương trình khác.` };
    }
    const check = await findConditionMentions(codes[0], { limit: 1 });
    if (check.hasQuestionMarkVariant) return { ...base, toolUsed: "none", reply: `Nguồn có mã ${check.courseCode}? dễ nhầm với ${check.courseCode}. Bạn vui lòng xác minh mã với nguồn học phần trước khi tra quan hệ.` };
    const graph = await queryConditionGraph(codes[0], { direction: "forward", maxDepth, maxNodes: 150 });
    const root = graph.nodes.find(node => node.code === graph.root);
    if (root?.status !== "available") return { ...base, reply: root?.status === "ambiguous"
      ? `Mã ${graph.root} trùng trong CSV, cần kiểm tra trước khi tra quan hệ.`
      : `Chưa tìm thấy mã ${graph.root} trong CSV.` };

    // Display the full expression of each target course once, preserving every
    // AND/OR group instead of treating its individual edges as mandatory.
    const byCourse = new Map<string, GraphEdge>();
    for (const edge of graph.edges) {
      const previous = byCourse.get(edge.to);
      if (!previous || edge.depth < previous.depth) byCourse.set(edge.to, edge);
    }
    const conditions = [...byCourse.values()].sort((a, b) => a.depth - b.depth || a.to.localeCompare(b.to));
    const pages = Math.max(1, Math.ceil(conditions.length / PAGE_SIZE));
    if (page > pages) return { ...base, reply: `Có ${pages} trang kết quả. Bạn chọn trang từ 1 đến ${pages}.` };
    const clip = (value: string) => value.length > 900 ? `${value.slice(0, 900)}… [đã rút gọn; tra môn để xem chuỗi gốc]` : value;
    const lines = conditions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(edge =>
      `- Tầng ${edge.depth}, ${edge.to}: ${clip(edge.condition)}. Diễn giải: ${clip(describeConditionNode(edge.expression))}`);
    const unresolved = graph.relevantInvalidConditions;
    const missing = graph.nodes.filter(node => node.status === "missing").map(node => node.code);
    const ambiguous = graph.nodes.filter(node => node.status === "ambiguous").map(node => node.code);
    return { ...base, reply: ["Nguồn: CSV học phần ngày 26/10/2026.",
      ...(scope.kind === "selected" ? [`Môn gốc thuộc ${scope.label}; các điều kiện ngoài chương trình vẫn được giữ.`] : []),
      conditions.length ? `Điều kiện của ${graph.root} và các môn liên quan trong tối đa ${maxDepth} tầng:`
        : `Chưa có biểu thức điều kiện phân tích được cho ${graph.root} trong phạm vi đã tra.`,
      ...lines, ...(conditions.length > PAGE_SIZE ? [`Trang ${page}/${pages}.`] : []),
      ...(unresolved.length ? ["Chuỗi chưa thể phân tích, không dùng để suy quan hệ:", ...unresolved.slice(0, 5).map(item => `- ${item.courseCode}: ${clip(item.condition)} (${item.reason})`),
        ...(graph.relevantInvalidConditionCount > 5 ? ["Còn chuỗi chưa phân tích được; danh sách chỉ hiển thị tối đa 5."] : [])] : []),
      ...(missing.length ? [`Thiếu hồ sơ cho: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? ` và ${missing.length - 10} môn khác` : ""}.`] : []),
      ...(ambiguous.length ? [`Mã trùng, không tiếp tục suy quan hệ: ${ambiguous.slice(0, 10).join(", ")}${ambiguous.length > 10 ? ` và ${ambiguous.length - 10} môn khác` : ""}.`] : []),
      ...(graph.cycles.length ? ["Phát hiện vòng tham chiếu: " + graph.cycles.slice(0, 3).map(cycle => cycle.join(" → ")).join(";")] : []),
      ...(graph.depthLimited || graph.nodeLimited || graph.edgeLimited ? ["Kết quả bị giới hạn bởi độ sâu hoặc số lượng nút/cạnh."] : []),
      "Nhánh HOẶC là lựa chọn; không suy tất cả các môn xuất hiện là bắt buộc. Ô điều kiện trống hoặc thiếu hồ sơ không chứng minh môn không có điều kiện."].join("\n"),
      audit: { status: "success", toolRequest: { code: graph.root, scope: scope.label, page, maxDepth },
        toolResponseSummary: { total: conditions.length, page, maxDepth, invalidConditions: graph.relevantInvalidConditionCount,
          depthLimited: graph.depthLimited, nodeLimited: graph.nodeLimited, edgeLimited: graph.edgeLimited } } };
  } catch {
    return { ...base, reply: "Mình chưa đọc được dữ liệu điều kiện hoặc chương trình. Bạn vui lòng thử lại sau.",
      audit: { status: "tool_error", toolRequest: { codes } } };
  }
}
