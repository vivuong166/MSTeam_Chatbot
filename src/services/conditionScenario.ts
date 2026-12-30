import { parseCondition } from "./conditionParser";
import { conditionAlternatives, remainingConditionAlternatives } from "./conditionReasoning";

type Row = Record<string, string>;
const labels = { prior: "học trước", prerequisite: "học và đạt trước", concurrent: "học trước hoặc cùng kỳ" } as const;

/** Apply only facts stated in this question and only to previously displayed course conditions. */
export function answerConditionScenario(targets: string[], studied: string[], rows: Row[]): { reply: string; candidates?: string[] } {
  if (!studied.length || studied.some(code => !/^\d*[A-Z]{2,10}\d{3,6}[A-Z]?$/.test(code))) {
    return { reply: "Bạn cho mình mã học phần hợp lệ để kiểm tra giả định nhé." };
  }
  const byCode = new Map<string, Row[]>();
  for (const row of rows) {
    const code = row["Mã học phần"].toUpperCase();
    const entries = byCode.get(code) || [];
    entries.push(row); byCode.set(code, entries);
  }
  const candidates = targets.flatMap(code => {
    const matches = byCode.get(code) || [];
    if (matches.length !== 1 || byCode.has(`${code}?`)) return [];
    const raw = matches[0]["Học phần điều kiện"];
    const mentioned = studied.some(subject => new RegExp(`(?:^|[^A-Za-z0-9?])${subject}(?=$|[^A-Za-z0-9?])`, "i").test(raw));
    if (!mentioned) return [];
    const parsed = parseCondition(raw);
    if (!parsed.ok) return [{ code, row: matches[0], options: null }];
    const options = conditionAlternatives(parsed.expression);
    return [{ code, row: matches[0], options: options.ok ? options.alternatives : null }];
  });
  if (!candidates.length) return { reply: "Mình chưa thấy các môn bạn vừa nêu trong điều kiện đang được hỏi. Bạn cho mình mã môn đích để kiểm tra nhé." };
  if (candidates.length > 1) return { reply: `Bạn muốn kiểm tra điều kiện của môn nào?\n${candidates.map((item, index) => `${index + 1}. ${item.code} — ${item.row["Tên học phần"]}`).join("\n")}`,
    candidates: candidates.map(item => item.code) };
  const candidate = candidates[0];
  if (!candidate.options) return { reply: `Mình chưa thể phân tích đầy đủ điều kiện của ${candidate.code} — ${candidate.row["Tên học phần"]}, nên chưa thể kết luận. Bạn hãy đối chiếu điều kiện gốc: ${candidate.row["Học phần điều kiện"]}.` };
  const remaining = remainingConditionAlternatives(candidate.options, new Map(studied.map(code => [code, "studied" as const])));
  const introduction = `Nếu bạn đã học ${studied.join(" và ")}, `;
  const name = `${candidate.code} — ${candidate.row["Tên học phần"]}`;
  const result = remaining.some(branch => branch.length === 0)
    ? `bạn đã đáp ứng điều kiện học phần của ${name} theo biểu thức trong CSV.${candidate.options.length > 1 ? " Bạn không cần hoàn thành các nhánh lựa chọn khác để đáp ứng điều kiện này." : ""}`
    : `để đáp ứng điều kiện học phần của ${name}, bạn còn cần ${remaining.map(branch =>
      branch.map(atom => `${atom.code} (${labels[atom.relation]})`).join(" và ")).join(" hoặc ")}.`;
  return { reply: `${introduction}${result}\nNguồn: CSV học phần ngày 26/10/2026. Đây là giả định, chưa đối chiếu kết quả học tập của bạn.` };
}
