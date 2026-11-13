import assert from "node:assert/strict";
import test from "node:test";
import { parseInteractionsQuery, parseKpiPeriod } from "./admin.controller";
import { AppError } from "../utils/appError";

test("parses an explicit KPI date range", () => {
  assert.deepEqual(
    parseKpiPeriod({ from: "2026-11-01", to: "2026-11-13" }, new Date("2026-11-13T00:00:00Z")),
    { from: "2026-11-01", to: "2026-11-13", timezone: "Asia/Ho_Chi_Minh" }
  );
});

test("rejects invalid KPI date ranges", () => {
  assert.throws(
    () => parseKpiPeriod({ from: "2026-11-14", to: "2026-11-13" }),
    (error: unknown) => error instanceof AppError && error.code === "INVALID_ADMIN_QUERY"
  );
});

test("limits and validates interaction list filters", () => {
  assert.deepEqual(parseInteractionsQuery({}), { limit: 50 });
  assert.deepEqual(parseInteractionsQuery({ limit: "20", status: "success" }), {
    limit: 20,
    status: "success"
  });
  assert.throws(
    () => parseInteractionsQuery({ limit: "101" }),
    (error: unknown) => error instanceof AppError && error.code === "INVALID_ADMIN_QUERY"
  );
});
