import type { ConditionRelation } from "./conditionParser";

/** Explicit markers from enclosing groups; undefined means no marked group. */
export type GroupMarker = "prerequisite" | "concurrent" | "conflict" | undefined;

/** Keep an explicit nested conflict unresolved instead of guessing precedence. */
export function enterConditionGroup(current: GroupMarker, relation: ConditionRelation): GroupMarker {
  if (relation === "unknown" || relation === "prior") return current;
  if (current === undefined || current === relation) return relation;
  return "conflict";
}

/** Unmarked courses inherit their group's marker; the AND/OR structure stays intact. */
export function effectiveCourseRelation(relation: ConditionRelation, group: GroupMarker): ConditionRelation {
  if (group === undefined) return relation;
  if (group === "conflict" || relation === "unknown") return "unknown";
  if (relation === "prior" || relation === group) return group;
  return "unknown";
}
