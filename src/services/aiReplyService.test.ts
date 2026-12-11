import assert from "node:assert/strict";
import test from "node:test";
import { AiReplyService, type PreparedAiReplyRequest } from "./aiReplyService";
import type { AgentReply } from "../domain/agent";
import type { InteractionStart } from "../repositories/interactionRepository";

const input: PreparedAiReplyRequest = {
  source: "teams",
  userKey: "teams:student-1",
  identityType: "anonymous",
  messageId: "message-1",
  text: "Vẽ cây IT3030"
};

function createService(startResult: InteractionStart) {
  const agentCalls: Array<{ userId: string; message: string }> = [];
  const completed: Array<{ interactionId: string; reply: AgentReply; latencyMs: number }> = [];
  const failed: Array<{ interactionId: string; errorCode: string; latencyMs: number }> = [];
  const service = new AiReplyService({
    conversationStore: {
      async getOrCreate() {
        return { id: "conversation-1", source: "teams", userKey: input.userKey, identityType: "anonymous" };
      }
    },
    interactionStore: {
      async start() {
        return startResult;
      },
      async complete(interactionId, reply, latencyMs) {
        completed.push({ interactionId, reply, latencyMs });
      },
      async fail(interactionId, errorCode, latencyMs) {
        failed.push({ interactionId, errorCode, latencyMs });
      }
    },
    agentResponder: {
      async reply(agentInput) {
        agentCalls.push(agentInput);
        return {
          reply: "Cây phụ thuộc của IT3030: https://api.toolhub.app/example.png",
          intent: "course_dependency_tree",
          toolUsed: "course_dependency_tree",
          courseLinks: ["https://api.toolhub.app/example.png"]
        };
      }
    },
    createRequestId: () => "request-new",
    now: () => 1_000
  });

  return { service, agentCalls, completed, failed };
}

test("creates one interaction, calls the agent, and completes the interaction", async () => {
  const { service, agentCalls, completed, failed } = createService({
    kind: "started",
    interactionId: "interaction-1"
  });

  const result = await service.reply(input);

  assert.equal(result.requestId, "request-new");
  assert.equal(result.deduplicated, false);
  assert.deepEqual(agentCalls, [{
    userId: "conversation-1",
    message: "Vẽ cây IT3030",
    conversationId: "conversation-1"
  }]);
  assert.equal(completed.length, 1);
  assert.equal(completed[0].interactionId, "interaction-1");
  assert.equal(failed.length, 0);
});

test("returns an already stored reply without calling the agent again", async () => {
  const { service, agentCalls, completed } = createService({
    kind: "duplicate",
    interaction: {
      id: "interaction-1",
      requestId: "request-original",
      status: "success",
      reply: "Phản hồi đã lưu",
      intent: "general",
      toolUsed: "none"
    }
  });

  const result = await service.reply(input);

  assert.equal(result.requestId, "request-original");
  assert.equal(result.agentReply.reply, "Phản hồi đã lưu");
  assert.equal(result.deduplicated, true);
  assert.equal(agentCalls.length, 0);
  assert.equal(completed.length, 0);
});

test("replays a stored CSV reply with its original tool", async () => {
  const { service, agentCalls } = createService({
    kind: "duplicate",
    interaction: { id: "csv-id", requestId: "csv-original", status: "success",
      reply: "Nguồn: CSV", intent: "course_search", toolUsed: "csv_catalog" }
  });
  const result = await service.reply({ ...input, text: "/csv 1DL242" });
  assert.equal(result.deduplicated, true);
  assert.equal(result.agentReply.toolUsed, "csv_catalog");
  assert.equal(result.requestId, "csv-original");
  assert.equal(agentCalls.length, 0);
});
