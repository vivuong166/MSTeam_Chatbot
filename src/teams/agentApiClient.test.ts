import assert from "node:assert/strict";
import test from "node:test";
import { AgentApiClient } from "./agentApiClient";

test("limits the Selenium test adapter to local Agent API addresses", () => {
  for (const address of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
    assert.doesNotThrow(() => new AgentApiClient(address, 1000));
  }
  for (const address of ["https://example.com", "http://localhost.example.com", "http://localhost@example.com", "file:///test"]) {
    assert.throws(() => new AgentApiClient(address, 1000), /must be local/);
  }
});
