import type { AgentReply } from "../domain/agent";
import { findConditionMentions } from "./conditionReferences";
import { queryConditionGraph } from "./conditionGraph";
import { compactConditionLegend, describeConditionNode } from "./conditionFormatter";
import { normalizeProgramText } from "./programCatalog";
import { resolveProgramScope, type ProgramScope } from "./programScope";
import { conditionAlternatives, remainingConditionAlternatives } from "./conditionReasoning";
import { calculateDirectAdvice, renderDirectAdvice, uniqueCourseNames } from "./conditionAdvice";
import { getCsvCatalogRows } from "./csvCatalog";

const PAGE_SIZE = 10;
const SOURCE = "Nguồn: CSV học phần ngày 26/10/2026.";

/** Reference edges retain their complete conditions; an edge is not an unconditional requirement. */
export async function replyFromConditionMentions(question: string, codes: string[], scopeOverride?: ProgramScope): Promise<AgentReply> {
  const base = { intent: "course_search", toolUsed: "csv_catalog" } as const;
  const normalized = normalizeProgramText(question);
  const indirect = /\b(?:gian tiep|nhieu tang|\d+ tang|chuoi quan he|duong di|truyen tiep)\b/.test(normalized);
  const requestedDepth = normalized.match(/\b(\d+)\s+tang\b/);
  const maxDepth = requestedDepth ? Number(requestedDepth[1]) : indirect ? 3 : 1;
  const requestedRelation = /\btien quyet\b/.test(normalized) ? "prerequisite"
    : /\bsong hanh\b/.test(normalized) ? "concurrent"
      : /\bhoc truoc\b/.test(normalized) ? "prior" : undefined;
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 1 || maxDepth > 8) {
    return { ...base, toolUsed: "none", reply: "Bạn chọn độ sâu từ 1 đến 8 tầng để tra cứu nhé." };
  }
  if (codes.length !== 1) {
    return { ...base, toolUsed: "none", reply: "Bạn cho mình đúng một mã học phần để tra các ô điều kiện có nhắc tới mã đó nhé." };
  }
  try {
    const resolved = scopeOverride ?? await resolveProgramScope(question);
    if (resolved.kind === "clarify") return { ...base, toolUsed: "none", reply: resolved.reply };
    const destinationCodes = resolved.kind === "selected" ? resolved.destinationCodes : undefined;
    const scope = resolved.label;
    const pageMatch = normalized.match(/\btrang\s+(\d+)\b/);
    if (/\btrang\b/.test(normalized) && !pageMatch) return { ...base, toolUsed: "none", reply: "Bạn cho mình số trang cần xem nhé." };
    const page = pageMatch ? Number(pageMatch[1]) : 1;
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return { ...base, toolUsed: "none", reply: "Số trang không hợp lệ." };
    const result = await findConditionMentions(codes[0], { destinationCodes, limit: 1 });
    if (result.hasQuestionMarkVariant) return { ...base, toolUsed: "none",
      reply: `Nguồn có mã ${result.courseCode}? dễ nhầm với ${result.courseCode}. Bạn vui lòng xác minh mã với nguồn học phần trước khi tra quan hệ.` };
    const graph = await queryConditionGraph(codes[0], { direction: "reverse", maxDepth, maxNodes: 150, destinationCodes });
    // A multi-hop path may combine alternative branches and different relation
    // types. Do not label the whole path with a single inferred relation type.
    const edges = graph.edges.filter(edge => !requestedRelation || maxDepth > 1 ||
      edge.occurrences.some(occurrence => occurrence.relation === requestedRelation))
      .sort((a, b) => a.depth - b.depth || a.to.localeCompare(b.to) || a.from.localeCompare(b.from));
    const unresolvedGroups = requestedRelation && maxDepth === 1 ? graph.edges.filter(edge =>
      edge.occurrences.some(occurrence => occurrence.relation === "unknown" &&
        occurrence.contexts.some(context => context.kind === "group" && context.relation !== "unknown")))
      .sort((a, b) => a.to.localeCompare(b.to)) : [];
    const pages = Math.max(1, Math.ceil(edges.length / PAGE_SIZE));
    if (page > pages) return { ...base, reply: `Có ${pages} trang kết quả. Bạn chọn trang từ 1 đến ${pages}.` };
    const clip = (text: string) => text.length > 900 ? `${text.slice(0, 900)}… [đã rút gọn; tra môn để xem chuỗi gốc]` : text;
    const relationText = { prior: "học trước", prerequisite: "học và đạt trước", concurrent: "học trước hoặc cùng kỳ" } as const;
    const hypothetical = (expression: typeof edges[number]["expression"]): string => {
      if (maxDepth !== 1) return "";
      const parsed = conditionAlternatives(expression);
      if (!parsed.ok) return "";
      const remaining = remainingConditionAlternatives(parsed.alternatives, new Map([[codes[0], "studied"]]));
      if (remaining.some(branch => branch.length === 0)) return ` Nếu đã học ${codes[0]}, điều kiện học phần này đã được đáp ứng.`;
      const choices = remaining.map(branch => branch.map(atom => `${atom.code} (${relationText[atom.relation]})`).join(" và "));
      return ` Nếu đã học ${codes[0]}, cần thêm: ${choices.join(" hoặc ")}.`;
    };
    const lines = edges.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(edge =>
      `- Tầng ${edge.depth}: ${edge.from} → ${edge.to}.${hypothetical(edge.expression)} Điều kiện gốc: ${clip(edge.condition)}. Diễn giải: ${clip(describeConditionNode(edge.expression, undefined, true))}`);
    const unresolved = graph.relevantInvalidConditions.filter(item =>
      !destinationCodes || destinationCodes.has(item.courseCode) || graph.nodes.some(node => node.code === item.courseCode));
    const notice = "Mỗi mũi tên chỉ cho biết mã xuất hiện trong một biểu thức điều kiện; nhánh HOẶC là lựa chọn, không suy tất cả các môn là bắt buộc. Đường nhiều tầng là đường tham chiếu, cần xem đầy đủ từng biểu thức. Dữ liệu có thể thiếu.";
    const directSummary = maxDepth === 1 && !requestedRelation && edges.length > 0;
    let friendly: string[] = [];
    if (directSummary) {
      const names = uniqueCourseNames(await getCsvCatalogRows());
      friendly = renderDirectAdvice(calculateDirectAdvice(codes[0], edges.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)), names);
    }
    return { ...base, reply: [...friendly, ...(directSummary ? [] : [SOURCE, `Phạm vi môn đích: ${scope}.`]),
      ...(result.found ? [] : [`Mã ${result.courseCode} không có hồ sơ riêng trong CSV; chỉ báo các lần xuất hiện nếu có.`]),
      ...(requestedRelation && maxDepth > 1 ? ["Đường nhiều tầng dưới đây không được gán một loại quan hệ chung; hãy xem từng biểu thức và lựa chọn."] : []),
      ...(requestedRelation && maxDepth === 1 ? ["Chỉ hiển thị quan hệ cùng loại được hỏi; ký hiệu sau nhóm áp dụng cho từng môn, vẫn giữ nhánh VÀ/HOẶC."] : []),
      ...(directSummary ? [] : [edges.length ? `Các học phần liên quan đến ${result.courseCode} trong tối đa ${maxDepth} tầng (có thể có môn trung gian ngoài bộ lọc):` : `Chưa tìm thấy đường tham chiếu phân tích được từ ${result.courseCode} phù hợp loại quan hệ và phạm vi đã tra.`, ...lines]),
      ...(edges.length > PAGE_SIZE ? [`Trang ${page}/${pages}.`] : []),
      ...(lines.length ? [compactConditionLegend] : []),
      ...(unresolvedGroups.length ? ["Các biểu thức có ký hiệu lồng nhau cần đối chiếu; chưa xếp loại cho từng môn liên quan:",
        ...unresolvedGroups.slice(0, 5).map(edge => `- ${edge.to}: ${clip(edge.condition)}`),
        ...(unresolvedGroups.length > 5 ? [`Còn ${unresolvedGroups.length - 5} biểu thức nhóm chưa hiển thị.`] : [])] : []),
      ...(unresolved.length ? ["Chuỗi chưa thể phân tích, không dùng để suy quan hệ:", ...unresolved.slice(0, 5).map(item => `- ${item.courseCode}: ${clip(item.condition)} (${item.reason})`),
        ...(graph.relevantInvalidConditionCount > 5 ? ["Còn chuỗi chưa phân tích được; danh sách chỉ hiển thị tối đa 5."] : [])] : []),
      ...(graph.nodes.some(node => node.status === "missing") ? [`Thiếu hồ sơ cho: ${graph.nodes.filter(node => node.status === "missing").map(node => node.code).join(", ")}.`] : []),
      ...(graph.cycles.length ? ["Phát hiện vòng tham chiếu: " + graph.cycles.slice(0, 3).map(cycle => cycle.join(" → ")).join("; ")] : []),
      ...(graph.nodeLimited || graph.edgeLimited || graph.depthLimited && !directSummary ? ["Kết quả bị giới hạn bởi độ sâu hoặc số lượng nút/cạnh."] : []),
      ...(directSummary ? ["Danh sách xét quan hệ trực tiếp; một biểu thức có thể có nhánh HOẶC, không suy tất cả các môn là bắt buộc. Chưa đối chiếu kết quả học tập của bạn. Dữ liệu có thể thiếu.", `Phạm vi môn đích: ${scope}.`, SOURCE] : [notice])].join("\n"),
      audit: { status: "success", toolRequest: { code: codes[0], scope, page, maxDepth },
        toolResponseSummary: { total: edges.length, emptyConditions: graph.emptyConditions, found: result.found, page, maxDepth,
          invalidConditions: graph.relevantInvalidConditionCount, depthLimited: graph.depthLimited, nodeLimited: graph.nodeLimited,
          visibleTargets: maxDepth === 1 ? [...new Set(edges.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(edge => edge.to))] : [] } } };
  } catch {
    return { ...base, reply: "Mình chưa đọc được dữ liệu điều kiện hoặc chương trình. Bạn vui lòng thử lại sau.",
      audit: { status: "tool_error", toolRequest: { codes } } };
  }
}
