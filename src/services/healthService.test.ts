import assert from "node:assert/strict";
import test from "node:test";
import { HealthService } from "./healthService";

test("reports healthy when PostgreSQL is reachable", async () => {
  const service = new HealthService({ async checkDatabase() {} });

  const report = await service.getReport();

  assert.equal(report.status, "ok");
  assert.equal(report.database, "connected");
  assert.equal("geminiApiKey" in report, false);
});

test("reports degraded without leaking connection errors", async () => {
  const service = new HealthService({
    async checkDatabase() { throw new Error("postgres://secret@host unavailable"); }
  });

  const report = await service.getReport();

  assert.equal(report.status, "degraded");
  assert.equal(report.database, "unavailable");
});
