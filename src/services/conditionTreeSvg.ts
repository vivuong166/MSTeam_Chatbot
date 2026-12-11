import type { ConditionGraph } from "./conditionGraph";
import type { ConditionNode, ConditionRelation } from "./conditionParser";
import { effectiveCourseRelation, enterConditionGroup, type GroupMarker } from "./conditionSemantics";

type Line = { depth: number; parent: number | null; text: string; kind: "course" | "logic" | "note" };
const MAX_LINES = 140;
const rowHeight = 38;
const escapeXml = (value: string): string => value.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
}[c]!));
const short = (text: string, length = 95) => text.length > length ? `${text.slice(0, length - 1)}…` : text;

function relationLabel(relation: ConditionRelation): string {
  switch (relation) {
    case "prior": return "học trước";
    case "prerequisite": return "tiên quyết: học và đạt trước";
    case "concurrent": return "song hành: học trước hoặc đăng ký cùng kỳ";
    default: return "ký hiệu lồng nhau cần đối chiếu";
  }
}

/** An outline of full AND/OR expression trees, expanded only within graph limits. */
export function renderConditionTreesSvg(graphs: ConditionGraph[], maxDepth: number): string {
  if (!graphs.length || graphs.length > 4) throw new Error("Invalid tree count");
  const lines: Line[] = [];
  let omitted = false;
  function add(line: Line): number | null {
    if (lines.length >= MAX_LINES) { omitted = true; return null; }
    lines.push(line);
    return lines.length - 1;
  }
  for (const graph of graphs) {
    const nodeByCode = new Map(graph.nodes.map(node => [node.code, node]));
    const byTarget = new Map<string, typeof graph.edges[number]>();
    for (const edge of graph.edges) if (!byTarget.has(edge.to)) byTarget.set(edge.to, edge);
    const invalidByCode = new Map(graph.relevantInvalidConditions.map(item => [item.courseCode, item]));

    function walkCourse(code: string, depth: number, parent: number | null, level: number,
      relation: ConditionRelation | null, ancestors: ReadonlySet<string>): void {
      const info = nodeByCode.get(code);
      const label = relation ? ` — ${relationLabel(relation)}` : "";
      const status = info?.status === "missing" ? " — thiếu hồ sơ trong CSV" : info?.status === "ambiguous" ? " — mã trùng" : !info ? " — ngoài giới hạn duyệt" : "";
      const current = add({ depth, parent, text: `${code}${label}${status}${info?.name ? ` — ${info.name}` : ""}`, kind: "course" });
      if (current === null) return;
      if (ancestors.has(code)) { add({ depth: depth + 1, parent: current, text: "Vòng tham chiếu: dừng mở rộng nhánh này.", kind: "note" }); return; }
      if (level >= maxDepth) return;
      const invalid = invalidByCode.get(code);
      if (invalid) {
        add({ depth: depth + 1, parent: current, text: `Chưa phân tích được: ${invalid.condition} (${invalid.reason})`, kind: "note" });
        return;
      }
      const edge = byTarget.get(code);
      if (!edge) {
        if (info?.status === "available") add({ depth: depth + 1, parent: current, text: "Không có dữ liệu điều kiện có thể phân tích trong phạm vi đã duyệt.", kind: "note" });
        return;
      }
      const next = new Set(ancestors); next.add(code);
      // A marker belongs only to the current expression, not to conditions of a nested course.
      walkExpression(edge.expression, depth + 1, current, level, undefined, next);
    }

    function walkExpression(node: ConditionNode, depth: number, parent: number, level: number,
      group: GroupMarker, ancestors: ReadonlySet<string>): void {
      if (node.kind === "course") {
        walkCourse(node.code, depth, parent, level + 1, effectiveCourseRelation(node.relation, group), ancestors);
        return;
      }
      if (node.kind === "group") {
        const marked = node.relation !== "unknown";
        const text = marked ? `NHÓM — ký hiệu nhóm: ${relationLabel(node.relation)}` : "NHÓM";
        const current = add({ depth, parent, text, kind: "logic" });
        if (current !== null) walkExpression(node.child, depth + 1, current, level, enterConditionGroup(group, node.relation), ancestors);
        return;
      }
      const current = add({ depth, parent, text: node.kind === "and" ? "VÀ — các nhóm cùng cần đáp ứng" : "HOẶC — chọn một nhánh", kind: "logic" });
      if (current !== null) for (const child of node.children) walkExpression(child, depth + 1, current, level, group, ancestors);
    }

    walkCourse(graph.root, 0, null, 0, null, new Set());
  }
  const width = 1200, header = 110, height = header + Math.max(lines.length, 1) * rowHeight + 75;
  const paths = lines.map((line, index) => {
    if (line.parent === null) return "";
    const x = 28 + Math.min(line.depth, 20) * 34;
    const parent = lines[line.parent];
    const parentX = 28 + Math.min(parent.depth, 20) * 34;
    const y = header + index * rowHeight + 15;
    const parentY = header + line.parent * rowHeight + 15;
    return `<path d="M ${parentX + 14} ${parentY + 15} V ${y} H ${x}" fill="none" stroke="#94a3b8" stroke-width="1.5"/>`;
  }).join("");
  const elements = lines.map((line, index) => {
    const x = 28 + Math.min(line.depth, 20) * 34, y = header + index * rowHeight;
    const fill = line.kind === "course" ? "#e8f2ff" : line.kind === "logic" ? "#fff3d6" : "#f1f5f9";
    const visible = short(line.text, Math.max(16, Math.floor((width - x - 55) / 8)));
    return `<g><title>${escapeXml(line.text)}</title><rect x="${x}" y="${y}" width="${Math.max(width - x - 30, 100)}" height="30" rx="6" fill="${fill}"/><text x="${x + 10}" y="${y + 20}" font-size="14" fill="#17243a">${escapeXml(visible)}</text></g>`;
  }).join("");
  const status = omitted || graphs.some(graph => graph.depthLimited || graph.nodeLimited || graph.edgeLimited)
    ? "Sơ đồ có giới hạn độ sâu/số nút; không thể hiện toàn bộ dữ liệu."
    : "Dữ liệu điều kiện có thể thiếu; cần đối chiếu nguồn khi đăng ký học.";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Cây điều kiện học phần từ CSV"><rect width="100%" height="100%" fill="#ffffff"/><g font-family="Segoe UI, Arial, sans-serif"><text x="28" y="34" font-size="23" font-weight="700" fill="#10253f">Cây điều kiện học phần — CSV 26/10/2026</text><text x="28" y="60" font-size="14" fill="#475569">VÀ: đáp ứng các nhánh • HOẶC: chọn một nhánh • Giới hạn ${maxDepth} tầng học phần</text><text x="28" y="82" font-size="13" fill="#475569">Ký hiệu sau nhóm áp dụng cho từng môn, giữ nguyên các nhánh VÀ/HOẶC.</text>${paths}${elements}<text x="28" y="${height - 27}" font-size="13" fill="#475569">${escapeXml(status)}</text></g></svg>`;
}
