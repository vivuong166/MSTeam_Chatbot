import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { request as httpRequest } from "node:http";
import test from "node:test";
import { app } from "./app";
import { conditionTreeSvgStore, treeImageStore } from "./services/treeImageStore";
import { aiReplyService, type PreparedAiReplyRequest } from "./services/aiReplyService";
import { env } from "./config/env";

test("serves the local test console and its client script on loopback", async (context) => {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const address = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${address.port}`;
  const page = await fetch(`${origin}/tester/`);
  const script = await fetch(`${origin}/tester/tester.js`);
  const controlPanel = await fetch(`${origin}/sidebar/`);
  const unauthorizedStatus = await fetch(`${origin}/bot-control/status`);
  const unauthorizedAdmin = await fetch(`${origin}/admin/kpi`);
  const controlStatus = await fetch(`${origin}/bot-control/status`, {
    headers: env.admin.apiKey ? { "x-admin-api-key": env.admin.apiKey } : {}
  });

  assert.equal(page.status, 200);
  assert.match(await page.text(), /Local Test Console/);
  assert.equal(script.status, 200);
  assert.match(await script.text(), /\/ai\/reply/);
  assert.equal(controlPanel.status, 200);
  assert.match(await controlPanel.text(), /Teams Bot Control Center/);
  assert.equal(unauthorizedStatus.status, env.admin.apiKey ? 401 : 503);
  assert.equal(unauthorizedAdmin.status, env.admin.apiKey ? 401 : 503);
  assert.equal(controlStatus.status, env.admin.apiKey ? 200 : 503);
  if (env.admin.apiKey) assert.equal(typeof (await controlStatus.json() as { testOnly?: unknown }).testOnly, "boolean");
});

test("serves a temporary group tree as a PNG", async (context) => {
  const treeId = treeImageStore.save(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const address = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${address.port}/ai/course-trees/${treeId}.png`);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.deepEqual(
    Buffer.from(await response.arrayBuffer()),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
  );
});

test("serves CSV trees as sandboxed SVG without reusing the PNG route", async (context) => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  const id = conditionTreeSvgStore.save(svg);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${address.port}`;
  const response = await fetch(`${origin}/ai/course-trees/${id}.svg`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /^image\/svg\+xml/);
  assert.match(response.headers.get("content-security-policy") || "", /sandbox/);
  assert.equal(await response.text(), svg.toString());
  const other = await fetch(`${origin}/ai/course-trees/${id}.png`);
  assert.equal(other.status, 404);
});

test("restricts local reply requests and never treats a claimed Teams source as authenticated", async (context) => {
  const original = aiReplyService.reply;
  const calls: PreparedAiReplyRequest[] = [];
  aiReplyService.reply = async input => {
    calls.push(input);
    return { agentReply: { reply: "test", intent: "general", toolUsed: "none" }, requestId: "test-id", userKey: input.userKey, deduplicated: false };
  };
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(async () => {
    aiReplyService.reply = original;
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const body = JSON.stringify({ source: "teams", userKey: "teams:test-person", identityType: "teams", conversationId: "someone-else", text: "hi" });
  const post = (headers: Record<string, string>, value = body) => fetch(`${origin}/ai/reply`, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: value
  });
  const outsideHostStatus = await new Promise<number>((resolve, reject) => {
    const request = httpRequest(`${origin}/ai/reply`, { method: "POST", headers: {
      host: "outside.example", "content-type": "application/json", connection: "close"
    } }, response => { response.resume(); response.on("end", () => resolve(response.statusCode || 0)); });
    request.on("error", reject);
    request.end(body);
  });
  assert.equal(outsideHostStatus, 404);
  assert.equal((await post({ origin: "https://outside.example" })).status, 404);
  assert.equal((await post({ "x-forwarded-for": "203.0.113.1" })).status, 404);
  assert.equal((await post({}, JSON.stringify({ source: "teams", userKey: "teams:unknown", text: "hi" }))).status, 400);
  assert.equal((await post({}, JSON.stringify({ source: "teams", userKey: "teams-display:Tên không mã", text: "hi" }))).status, 400);
  assert.equal((await post({}, JSON.stringify({ source: "teams", userKey: "teams-display:Nguyễn Văn A 20235663", text: "hi" }))).status, 200);
  const sensitive = await post({}, JSON.stringify({ source: "api", userKey: "test", text: "Mật khẩu của tôi là abc123" }));
  assert.equal(sensitive.status, 400);
  assert.equal((await sensitive.json() as { error: { code: string } }).error.code, "SENSITIVE_INPUT");
  assert.equal(calls.length, 1);
  assert.equal((await post({})).status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].identityType, "anonymous");
  assert.equal(Object.prototype.hasOwnProperty.call(calls[0], "conversationId"), false);
});
