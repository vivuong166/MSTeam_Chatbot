import type { ConditionNode } from "./conditionParser";
import { conditionAlternatives, remainingConditionAlternatives, type ConditionAtom } from "./conditionReasoning";

export type DirectAdvice = {
  sourceCode: string;
  entries: Array<{ code: string; remaining: ConditionAtom[][] | null }>;
};

export function uniqueCourseNames(rows: Array<Record<string, string>>): Map<string, string> {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row["Mã học phần"].toUpperCase(), (counts.get(row["Mã học phần"].toUpperCase()) || 0) + 1);
  return new Map(rows.filter(row => counts.get(row["Mã học phần"].toUpperCase()) === 1 &&
    !counts.has(`${row["Mã học phần"].toUpperCase()}?`)).map(row => [row["Mã học phần"].toUpperCase(), row["Tên học phần"]]));
}

/** Calculate facts independently from presentation and never assume a course was passed. */
export function calculateDirectAdvice(sourceCode: string, edges: Array<{ to: string; expression: ConditionNode }>): DirectAdvice {
  return { sourceCode, entries: edges.map(edge => {
    const options = conditionAlternatives(edge.expression);
    return { code: edge.to, remaining: options.ok
      ? remainingConditionAlternatives(options.alternatives, new Map([[sourceCode, "studied"]])) : null };
  }) };
}

/** Names are taken from unique CSV rows; missing or ambiguous names are left out. */
export function renderDirectAdvice(facts: DirectAdvice, names: ReadonlyMap<string, string>): string[] {
  const title = (code: string) => names.has(code) ? `${code} — ${names.get(code)}` : code;
  const relation = { prior: "học trước", prerequisite: "học và đạt trước", concurrent: "học trước hoặc cùng kỳ" } as const;
  const fulfilled = facts.entries.filter(entry => entry.remaining?.some(branch => branch.length === 0));
  const missing = facts.entries.filter(entry => entry.remaining && !entry.remaining.some(branch => branch.length === 0));
  const unknown = facts.entries.filter(entry => !entry.remaining);
  const output = [`${title(facts.sourceCode)} có liên quan trực tiếp đến điều kiện của ${facts.entries.length} học phần đang hiển thị. Nếu bạn đã học môn này:`];
  if (fulfilled.length) output.push("Bạn đã đáp ứng điều kiện học phần của:", ...fulfilled.map(entry => `- ${title(entry.code)}.`));
  if (missing.length) output.push("Các học phần sau còn điều kiện cần đáp ứng:", ...missing.map(entry => {
    const choices = entry.remaining!.map(branch => branch.map(atom => `${title(atom.code)} (${relation[atom.relation]})`).join(" và "));
    return `- ${title(entry.code)}: ${choices.join(" hoặc ")}.`;
  }));
  if (unknown.length) output.push("Cần kiểm tra thêm biểu thức điều kiện của:", ...unknown.map(entry => `- ${title(entry.code)}.`));
  return output;
}
