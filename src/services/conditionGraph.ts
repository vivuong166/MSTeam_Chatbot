import { getCsvCatalogRows } from "./csvCatalog";
import { parseCondition, type ConditionNode } from "./conditionParser";
import { effectiveCourseRelation, enterConditionGroup, type GroupMarker } from "./conditionSemantics";

type SourceRow = Record<string, string>;
type CourseRelation = "prerequisite" | "concurrent" | "prior" | "unknown";

/** The complete expression is retained on each edge: an edge alone is not a requirement. */
export type GraphOccurrence = {
  relation: CourseRelation;
  contexts: Array<{ kind: "and" | "or" | "group"; relation?: CourseRelation }>;
};
export type GraphEdge = {
  from: string;
  to: string;
  condition: string;
  expression: ConditionNode;
  occurrences: GraphOccurrence[];
  /** Minimum traversal depth of this edge from the requested course. */
  depth: number;
};
export type GraphNode = {
  code: string;
  name: string | null;
  depth: number;
  status: "available" | "missing" | "ambiguous";
};
export type ConditionGraph = {
  root: string;
  direction: "forward" | "reverse";
  nodes: GraphNode[];
  edges: GraphEdge[];
  cycles: string[][];
  invalidConditions: Array<{ courseCode: string; condition: string; reason: string }>;
  invalidConditionCount: number;
  /** Unparsed expressions that refer to the root (or belong to the root). */
  relevantInvalidConditions: Array<{ courseCode: string; condition: string; reason: string }>;
  relevantInvalidConditionCount: number;
  emptyConditions: number;
  depthLimited: boolean;
  nodeLimited: boolean;
  edgeLimited: boolean;
  source: { file: string; date: string };
};
export type GraphOptions = {
  direction: "forward" | "reverse";
  maxDepth?: number;
  maxNodes?: number;
  /** Filter targets only after traversal, retaining paths through other courses. */
  destinationCodes?: ReadonlySet<string>;
  loadRows?: () => Promise<SourceRow[]>;
};

function occurrences(node: ConditionNode, contexts: GraphOccurrence["contexts"] = [], group: GroupMarker = undefined): Array<{ code: string; occurrence: GraphOccurrence }> {
  if (node.kind === "course") return [{ code: node.code.toUpperCase(), occurrence: {
    relation: effectiveCourseRelation(node.relation, group),
    contexts
  } }];
  if (node.kind === "group") return occurrences(node.child, [...contexts, { kind: "group", relation: node.relation }], enterConditionGroup(group, node.relation));
  return node.children.flatMap(child => occurrences(child, [...contexts, { kind: node.kind }], group));
}

function detectCycles(nodes: string[], edges: GraphEdge[]): string[][] {
  const adj = new Map<string, string[]>();
  for (const edge of edges) adj.set(edge.from, [...(adj.get(edge.from) || []), edge.to]);
  const active = new Set<string>(), done = new Set<string>(), stack: string[] = [];
  const result: string[][] = [];
  function visit(code: string): void {
    active.add(code); stack.push(code);
    for (const next of adj.get(code) || []) {
      if (active.has(next)) {
        const path = [...stack.slice(stack.indexOf(next)), next];
        if (result.length < 20) result.push(path);
      } else if (!done.has(next)) visit(next);
    }
    stack.pop(); active.delete(code); done.add(code);
  }
  for (const code of nodes) if (!done.has(code)) visit(code);
  return result;
}

/**
 * Traverse a bounded graph of references, not individual unconditional course
 * requirements. `from -> to` means from appears in the condition of to.
 * Whole expressions and nesting context remain available to the caller.
 */
export async function queryConditionGraph(rootCode: string, options: GraphOptions): Promise<ConditionGraph> {
  const root = rootCode.trim().toUpperCase();
  const maxDepth = options.maxDepth ?? 3, maxNodes = options.maxNodes ?? 100;
  if (!/^[A-Z0-9?]{1,64}$/.test(root)) throw new Error("Invalid course code");
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 1 || maxDepth > 8 ||
      !Number.isSafeInteger(maxNodes) || maxNodes < 1 || maxNodes > 500) throw new Error("Invalid graph limits");
  if (options.destinationCodes && options.direction !== "reverse") throw new Error("Destination filter requires reverse traversal");

  const rows = await (options.loadRows ?? getCsvCatalogRows)();
  const byCode = new Map<string, SourceRow[]>();
  for (const row of rows) {
    const code = row["Mã học phần"].trim().toUpperCase();
    if (!code) continue;
    byCode.set(code, [...(byCode.get(code) || []), row]);
  }
  const allEdges: Array<Omit<GraphEdge, "depth">> = [];
  const INDEX_EDGE_LIMIT = 200_000;
  let indexLimited = false;
  const invalid: ConditionGraph["invalidConditions"] = [];
  const allInvalid: ConditionGraph["invalidConditions"] = [];
  let invalidCount = 0, emptyConditions = 0;
  const markInvalid = (courseCode: string, condition: string, reason: string) => {
    invalidCount++;
    if (invalid.length < 20) invalid.push({ courseCode, condition, reason });
    allInvalid.push({ courseCode, condition, reason });
  };
  for (const [code, matches] of byCode) {
    if (matches.length !== 1) {
      for (const row of matches) markInvalid(code, row["Học phần điều kiện"] || "", "Mã học phần trùng trong CSV");
      continue;
    }
    const condition = matches[0]["Học phần điều kiện"] || "";
    if (!condition.trim()) { emptyConditions++; continue; }
    const parsed = parseCondition(condition);
    if (!parsed.ok) { markInvalid(code, condition, parsed.error.message); continue; }
    const grouped = new Map<string, GraphOccurrence[]>();
    for (const item of occurrences(parsed.expression)) {
      grouped.set(item.code, [...(grouped.get(item.code) || []), item.occurrence]);
    }
    for (const [from, found] of grouped) {
      if (allEdges.length >= INDEX_EDGE_LIMIT) { indexLimited = true; break; }
      allEdges.push({ from, to: code, condition, expression: parsed.expression, occurrences: found });
    }
  }
  const adjacency = new Map<string, Array<Omit<GraphEdge, "depth">>>();
  for (const edge of allEdges) {
    const key = options.direction === "forward" ? edge.to : edge.from;
    adjacency.set(key, [...(adjacency.get(key) || []), edge]);
  }
  const depths = new Map<string, number>([[root, 0]]), queue = [root], chosen: GraphEdge[] = [];
  let depthLimited = false, nodeLimited = false, edgeLimited = indexLimited;
  const EDGE_LIMIT = 2000;
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i], depth = depths.get(current)!;
    // Ambiguous rows cannot safely be used to continue an inferred path.
    if ((byCode.get(current)?.length || 0) > 1) continue;
    for (const edge of adjacency.get(current) || []) {
      const next = options.direction === "forward" ? edge.from : edge.to;
      if (depth >= maxDepth) { depthLimited = true; continue; }
      if (!depths.has(next)) {
        if (depths.size >= maxNodes) { nodeLimited = true; continue; }
        depths.set(next, depth + 1); queue.push(next);
      }
      if (chosen.length >= EDGE_LIMIT) { edgeLimited = true; continue; }
      chosen.push({ ...edge, depth: depth + 1 });
    }
  }
  let kept = new Set(depths.keys());
  let hasFilteredDestination = true;
  if (options.destinationCodes) {
    const allowed = new Set([...options.destinationCodes].map(value => value.trim().toUpperCase()));
    const selected = [...depths.keys()].filter(code => allowed.has(code) &&
      (code !== root || chosen.some(edge => edge.to === root)));
    hasFilteredDestination = selected.length > 0;
    kept = new Set([root, ...selected]);
    // Work backwards through all discovered edges to retain outside-program
    // intermediate nodes required for paths to selected destination courses.
    let changed = true;
    while (changed) {
      changed = false;
      for (const edge of chosen) if (kept.has(edge.to) && !kept.has(edge.from)) { kept.add(edge.from); changed = true; }
    }
  }
  const edges = hasFilteredDestination ? chosen.filter(edge => kept.has(edge.from) && kept.has(edge.to)) : [];
  // An invalid expression involving any explored node can hide another path.
  // Surface it as unresolved evidence rather than silently discarding it.
  const explored = [...depths.keys()].map(code => code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const relevantMention = new RegExp(`(?:^|[^A-Za-z0-9?])(?:${explored.join("|")})(?=$|[^A-Za-z0-9?])`, "i");
  const relevant = allInvalid.filter(item => depths.has(item.courseCode) || relevantMention.test(item.condition));
  // Prefer invalid expressions for actually visited courses when the display is capped.
  relevant.sort((a, b) => Number(depths.has(b.courseCode)) - Number(depths.has(a.courseCode)) ||
    Number(b.courseCode === root) - Number(a.courseCode === root));
  const nodes = [...depths].filter(([code]) => kept.has(code)).map(([code, depth]): GraphNode => {
    const data = byCode.get(code) || [];
    return { code, name: data.length === 1 ? data[0]["Tên học phần"] : null, depth,
      status: data.length === 0 ? "missing" : data.length === 1 ? "available" : "ambiguous" };
  });
  return { root, direction: options.direction, nodes, edges, cycles: detectCycles(nodes.map(node => node.code), edges),
    invalidConditions: invalid, invalidConditionCount: invalidCount,
    relevantInvalidConditions: relevant.slice(0, 20), relevantInvalidConditionCount: relevant.length, emptyConditions,
    depthLimited, nodeLimited, edgeLimited, source: { file: "courses.20261026 1.csv", date: "2026-10-26" } };
}
