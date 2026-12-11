import assert from "node:assert/strict";
import test from "node:test";
import { queryConditionGraph } from "./conditionGraph";

const row = (code: string, condition: string) => ({
  "Mã học phần": code,
  "Tên học phần": `Môn ${code}`,
  "Học phần điều kiện": condition
});
const fixture = [
  row("IT1000", "(IT2000!/IT3000=),IT4000"),
  row("IT2000", "IT5000"),
  row("IT4000", "IT1000"),
  row("IT5000", ""),
  row("IT6000", "IT2000"),
  row("IT7000", "IT6000"),
  row("IT8000", "(IT2000"),
  row("IT9000", "IT2000"),
  row("IT9000", "IT4000")
];
const loadRows = async () => fixture;

test("retains complete AND/OR expressions, suffixes, missing nodes and cycles", async () => {
  const result = await queryConditionGraph("IT1000", { direction: "forward", maxDepth: 3, loadRows });
  const choice = result.edges.find(edge => edge.from === "IT2000" && edge.to === "IT1000");
  assert.ok(choice);
  assert.equal(choice.condition, "(IT2000!/IT3000=),IT4000");
  assert.equal(choice.occurrences[0].relation, "prerequisite");
  assert.ok(choice.occurrences[0].contexts.some(context => context.kind === "or"));
  assert.equal(result.nodes.find(node => node.code === "IT3000")?.status, "missing");
  assert.ok(result.cycles.some(cycle => cycle.includes("IT1000") && cycle.includes("IT4000")));
  assert.ok(result.invalidConditions.some(item => item.courseCode === "IT8000"));
  assert.ok(result.invalidConditions.some(item => item.courseCode === "IT9000"));
});

test("filters reverse destinations without losing external intermediate nodes", async () => {
  const result = await queryConditionGraph("IT2000", {
    direction: "reverse", maxDepth: 3, destinationCodes: new Set(["IT7000"]), loadRows
  });
  assert.deepEqual(new Set(result.nodes.map(node => node.code)), new Set(["IT2000", "IT6000", "IT7000"]));
  assert.ok(result.edges.some(edge => edge.from === "IT2000" && edge.to === "IT6000"));
  assert.ok(result.edges.some(edge => edge.from === "IT6000" && edge.to === "IT7000"));
  assert.ok(result.edges.every(edge => edge.to !== "IT8000"));
  assert.ok(result.relevantInvalidConditions.some(item => item.courseCode === "IT8000" && item.condition === "(IT2000"));
});

test("applies a group marker to each course while preserving alternatives", async () => {
  const result = await queryConditionGraph("IT1000", {
    direction: "forward", loadRows: async () => [row("IT1000", "(IT2000/IT3000)!")]
  });
  const edge = result.edges.find(item => item.from === "IT2000");
  assert.ok(edge);
  assert.equal(edge.occurrences[0].relation, "prerequisite");
  assert.ok(edge.occurrences[0].contexts.some(item => item.kind === "group" && item.relation === "prerequisite"));
  assert.ok(edge.occurrences[0].contexts.some(item => item.kind === "or"));
  assert.equal(result.edges.find(item => item.from === "IT3000")?.occurrences[0].relation, "prerequisite");
  assert.equal(edge.condition, "(IT2000/IT3000)!");
});

test("applies concurrent group markers to both AND courses and leaves conflicting markers unresolved", async () => {
  const rows = [row("IT1000", "(IT2000,IT3000)="), row("IT4000", "(IT2000!,IT3000)=")];
  const result = await queryConditionGraph("IT2000", { direction: "reverse", loadRows: async () => rows });
  assert.equal(result.edges.find(edge => edge.to === "IT1000")?.occurrences[0].relation, "concurrent");
  assert.equal(result.edges.find(edge => edge.to === "IT4000")?.occurrences[0].relation, "unknown");
  const second = await queryConditionGraph("IT3000", { direction: "reverse", loadRows: async () => rows });
  assert.equal(second.edges.find(edge => edge.to === "IT1000")?.occurrences[0].relation, "concurrent");
  assert.equal(second.edges.find(edge => edge.to === "IT4000")?.occurrences[0].relation, "concurrent");
});

test("reports the limits without claiming the graph is complete", async () => {
  const shallow = await queryConditionGraph("IT2000", { direction: "reverse", maxDepth: 1, loadRows });
  assert.equal(shallow.depthLimited, true);
  assert.ok(shallow.nodes.every(node => node.depth <= 1));
  const small = await queryConditionGraph("IT1000", { direction: "forward", maxNodes: 2, loadRows });
  assert.equal(small.nodeLimited, true);
  assert.ok(small.nodes.length <= 2);
  await assert.rejects(queryConditionGraph("IT2000", { direction: "reverse", maxDepth: 9, loadRows }), /limits/);
  await assert.rejects(queryConditionGraph("IT2000", { direction: "forward", destinationCodes: new Set(), loadRows }), /filter/);
});

test("reports a depth boundary even when the next edge closes a cycle", async () => {
  const loadRows = async () => [row("IT1000", "IT2000"), row("IT2000", "IT1000")];
  const result = await queryConditionGraph("IT1000", { direction: "forward", maxDepth: 1, loadRows });
  assert.equal(result.depthLimited, true);
});

test("does not return a root self-loop when no destination matches a program filter", async () => {
  const result = await queryConditionGraph("IT1000", {
    direction: "reverse", maxDepth: 2, destinationCodes: new Set(["IT9999"]),
    loadRows: async () => [row("IT1000", "IT1000")]
  });
  assert.deepEqual(result.edges, []);
});

test("surfaces malformed conditions encountered beyond the root", async () => {
  const result = await queryConditionGraph("IT1000", {
    direction: "reverse", maxDepth: 2,
    loadRows: async () => [row("IT1000", ""), row("IT2000", "IT1000"), row("IT3000", "(IT2000")]
  });
  assert.ok(result.relevantInvalidConditions.some(item => item.courseCode === "IT3000" && item.condition === "(IT2000"));
});
