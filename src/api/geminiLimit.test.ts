import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../app";
import { env } from "../config/env";

test("display-limit endpoint rejects unauthenticated and invalid updates", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing address");
    const url = `http://127.0.0.1:${address.port}/bot-control/gemini/display-limit`;
    const unauth = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(unauth.status, 401);
    if (env.admin.apiKey) {
      const bad = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-admin-api-key": env.admin.apiKey },
        body: JSON.stringify({ model: "gemini-test", limit: -1 }) });
      assert.equal(bad.status, 400);
    }
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});
