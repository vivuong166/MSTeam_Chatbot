import type { ConditionNode, ConditionRelation } from "./conditionParser";
import { effectiveCourseRelation, enterConditionGroup, type GroupMarker } from "./conditionSemantics";

export type ConditionAtom = { code: string; relation: Exclude<ConditionRelation, "unknown"> };
export type ConditionAlternatives = { ok: true; alternatives: ConditionAtom[][] } |
  { ok: false; reason: "ambiguous_relation" | "too_complex" };

/** True only when the course occurs in every valid alternative. */
export function conditionRequiresCourse(alternatives: ConditionAtom[][], code: string): boolean {
  return alternatives.length > 0 && alternatives.every(branch => branch.some(atom => atom.code === code));
}

/** Expand the parsed expression without changing AND/OR or inherited markers. */
export function conditionAlternatives(expression: ConditionNode, limit = 32): ConditionAlternatives {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 256) return { ok: false, reason: "too_complex" };
  let failure: "ambiguous_relation" | "too_complex" | undefined;
  function walk(node: ConditionNode, group: GroupMarker): ConditionAtom[][] {
    if (node.kind === "course") {
      const relation = effectiveCourseRelation(node.relation, group);
      if (relation === "unknown") { failure = "ambiguous_relation"; return []; }
      return [[{ code: node.code, relation }]];
    }
    if (node.kind === "group") return walk(node.child, enterConditionGroup(group, node.relation));
    if (node.kind === "or") {
      const alternatives: ConditionAtom[][] = [];
      for (const child of node.children) {
        alternatives.push(...walk(child, group));
        if (failure || alternatives.length > limit) { failure ||= "too_complex"; return []; }
      }
      return alternatives;
    }
    let alternatives: ConditionAtom[][] = [[]];
    for (const child of node.children) {
      const next = walk(child, group);
      if (failure || alternatives.length * next.length > limit) { failure ||= "too_complex"; return []; }
      alternatives = alternatives.flatMap(left => next.map(right => [...left, ...right]));
      if (alternatives.some(items => items.length > 128)) { failure = "too_complex"; return []; }
    }
    return alternatives;
  }
  const alternatives = walk(expression, undefined);
  if (failure) return { ok: false, reason: failure };
  const unique = new Map<string, ConditionAtom[]>();
  for (const alternative of alternatives) {
    const atoms = [...new Map(alternative.map(atom => [`${atom.code}:${atom.relation}`, atom])).values()];
    const key = atoms.map(atom => `${atom.code}:${atom.relation}`).sort().join("|");
    unique.set(key, atoms);
  }
  return { ok: true, alternatives: [...unique.values()] };
}

/** A studied course does not prove that a prerequisite marked ! was passed. */
export function remainingConditionAlternatives(alternatives: ConditionAtom[][],
  facts: ReadonlyMap<string, "studied" | "passed" | "concurrent">): ConditionAtom[][] {
  const remaining = alternatives.map(alternative => alternative.filter(atom => {
    const fact = facts.get(atom.code);
    if (atom.relation === "prerequisite") return fact !== "passed";
    if (atom.relation === "prior") return fact !== "studied" && fact !== "passed";
    return fact !== "studied" && fact !== "passed" && fact !== "concurrent";
  }));
  const key = (atom: ConditionAtom) => `${atom.code}:${atom.relation}`;
  const unique = [...new Map(remaining.map(items => [items.map(key).sort().join("|"), items])).values()];
  return unique.filter((items, index) => !unique.some((other, otherIndex) => otherIndex !== index &&
    other.length < items.length && other.every(atom => items.some(item => key(item) === key(atom)))));
}
