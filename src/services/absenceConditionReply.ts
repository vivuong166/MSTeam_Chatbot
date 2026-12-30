import type { AgentReply } from "../domain/agent";
import { parseCondition } from "./conditionParser";
import { conditionAlternatives, conditionRequiresCourse } from "./conditionReasoning";
import { findConditionMentions, type ConditionMention } from "./conditionReferences";
import { getCsvCatalogRows } from "./csvCatalog";
import type { ProgramScope } from "./programScope";

/** An alternative without the course prevents a conclusion that it is required. */
export function classifyAbsence(condition: string, code: string): "required" | "alternative" | "unknown" {
  const parsed = parseCondition(condition);
  if (!parsed.ok) return "unknown";
  const expanded = conditionAlternatives(parsed.expression);
  if (!expanded.ok || !expanded.alternatives.length) return "unknown";
  return conditionRequiresCourse(expanded.alternatives, code) ? "required" : "alternative";
}

export async function replyForAbsence(code: string, scope: Exclude<ProgramScope, { kind: "clarify" }>): Promise<AgentReply> {
  const base = { intent: "course_search", toolUsed: "csv_catalog" } as const;
  try {
    const rows = await getCsvCatalogRows();
    const options = { destinationCodes: scope.kind === "selected" ? scope.destinationCodes : undefined, loadRows: async () => rows };
    const first = await findConditionMentions(code, { ...options, limit: 50 });
    if (first.hasQuestionMarkVariant) return { ...base, toolUsed: "none", reply:
      `Nguồn có mã ${code}? dễ nhầm với ${code}. Bạn vui lòng xác minh mã với nguồn học phần trước khi tra quan hệ.` };
    const matches = [...first.matches];
    while (matches.length < Math.min(first.total, 200)) {
      const page = await findConditionMentions(code, { ...options, offset: matches.length, limit: 50 });
      if (!page.matches.length) break;
      matches.push(...page.matches);
    }
    const groups: Record<"required" | "alternative" | "unknown", ConditionMention[]> = { required: [], alternative: [], unknown: [] };
    for (const item of matches) groups[classifyAbsence(item.condition, code)].push(item);
    const format = (items: ConditionMention[]) => items.slice(0, 50).map(item =>
      `- ${item.courseCode}${item.courseName ? ` — ${item.courseName}` : ""}`);
    const more = (items: ConditionMention[]) => items.length > 50 ? [`Còn ${items.length - 50} học phần trong nhóm chưa hiển thị.`] : [];
    const reply = [
      `Giả sử bạn không học ${code} trước và cũng không đăng ký học song hành môn này:`,
      ...(groups.required.length ? [`Điều kiện học phần của ${groups.required.length} môn sau đều cần ${code} trong mọi phương án; theo giả định này, bạn chưa đáp ứng được điều kiện đó:`, ...format(groups.required), ...more(groups.required)]
        : [`Trong các điều kiện đã phân tích, chưa tìm thấy môn nào bắt buộc có ${code} ở mọi phương án.`]),
      ...(groups.alternative.length ? [`${groups.alternative.length} môn có phương án điều kiện khác không cần ${code}:`, ...format(groups.alternative), ...more(groups.alternative),
        "Bạn vẫn cần đáp ứng các điều kiện của phương án thay thế; chưa thể kết luận bạn đủ điều kiện đăng ký."] : []),
      ...(groups.unknown.length ? ["Chưa thể kết luận với các môn sau vì điều kiện cần đối chiếu:",
        ...groups.unknown.slice(0, 50).map(item => `- ${item.courseCode}${item.courseName ? ` — ${item.courseName}` : ""}: ${item.condition.slice(0, 300)}`), ...more(groups.unknown)] : []),
      ...(matches.length < first.total ? [`Mới phân tích ${matches.length}/${first.total} điều kiện có nhắc ${code}; kết quả chưa đầy đủ.`] : []),
      ...(!first.found ? [`Không tìm thấy hồ sơ riêng của ${code} trong CSV; chỉ xét các điều kiện có nhắc mã này.`] : []),
      "Chỉ xét điều kiện học phần trực tiếp trong CSV, không kết luận khả năng đăng ký thực tế; dữ liệu có thể thiếu.",
      `Phạm vi môn đích: ${scope.label}.`, "Nguồn: CSV học phần ngày 26/10/2026."
    ].join("\n");
    return { ...base, reply, audit: { status: "success", toolRequest: { code, scope: scope.label, assumption: "not_studied_or_concurrent" },
      toolResponseSummary: { total: first.total, analyzed: matches.length, required: groups.required.length,
        alternative: groups.alternative.length, unknown: groups.unknown.length } } };
  } catch {
    return { ...base, reply: "Mình chưa đọc được dữ liệu điều kiện hoặc chương trình. Bạn vui lòng thử lại sau.",
      audit: { status: "tool_error", toolRequest: { code } } };
  }
}
