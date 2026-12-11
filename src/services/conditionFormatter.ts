import { parseCondition, type ConditionNode, type ConditionRelation } from "./conditionParser";
import { effectiveCourseRelation, enterConditionGroup, type GroupMarker } from "./conditionSemantics";

const labels: Record<Exclude<ConditionRelation, "unknown">, string> = {
  prior: "học trước: học xong trước, kết quả có thể chưa đạt",
  prerequisite: "tiên quyết: học và đạt trước",
  concurrent: "song hành: đã học trước hoặc đăng ký cùng kỳ"
};

const shortLabels: Record<Exclude<ConditionRelation, "unknown">, string> = {
  prior: "học trước", prerequisite: "tiên quyết", concurrent: "song hành"
};

export const compactConditionLegend = "Quy ước: học trước = học xong trước, có thể chưa đạt; tiên quyết = học và đạt trước; song hành = học trước hoặc cùng kỳ.";

/** Apply a group marker to its courses without flattening AND/OR branches. */
export function describeConditionNode(node: ConditionNode, group: GroupMarker = undefined, compact = false): string {
  const activeLabels = compact ? shortLabels : labels;
  if (node.kind === "course") {
    const relation = effectiveCourseRelation(node.relation, group);
    return node.code + (relation === "unknown" ? " [ký hiệu lồng nhau cần đối chiếu]" : ` [${activeLabels[relation]}]`);
  }
  if (node.kind === "group") {
    const marked = node.relation !== "unknown";
    const inner = describeConditionNode(node.child, enterConditionGroup(group, node.relation), compact);
    return `(${inner})` + (marked ? ` [ký hiệu cho nhóm: ${activeLabels[node.relation as Exclude<ConditionRelation, "unknown">]}]` : "");
  }
  return `(${node.children.map(child => describeConditionNode(child, group, compact)).join(node.kind === "and" ? " VÀ " : " HOẶC ")})`;
}

export function describeCondition(raw: string, compact = false): string {
  const parsed = parseCondition(raw);
  return parsed.ok
    ? describeConditionNode(parsed.expression, undefined, compact)
    : `Chưa thể phân tích chuỗi điều kiện; giữ nguyên dữ liệu nguồn (${parsed.error.message}).`;
}
