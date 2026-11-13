import assert from "node:assert/strict";
import test from "node:test";
import type { AgentReply } from "../domain/agent";
import type { InteractionStart, StoredInteraction } from "../repositories/interactionRepository";
import { AiReplyService, type PreparedAiReplyRequest } from "./aiReplyService";

type Entry = StoredInteraction & { deduplicationKey: string };

class InMemoryInteractionStore {
  public readonly entries = new Map<string, Entry>();
  private readonly ids = new Map<string, string>();
  private nextId = 1;

  async start(input: {
    requestId: string;
    deduplicationKey: string;
  }): Promise<InteractionStart> {
    const existingId = this.ids.get(input.deduplicationKey);
    if (existingId) {
      return { kind: "duplicate", interaction: this.entries.get(existingId)! };
    }

    const interactionId = `interaction-${this.nextId++}`;
    this.ids.set(input.deduplicationKey, interactionId);
    this.entries.set(interactionId, {
      id: interactionId,
      requestId: input.requestId,
      status: "processing",
      reply: null,
      intent: null,
      toolUsed: null,
      deduplicationKey: input.deduplicationKey
    });
    return { kind: "started", interactionId };
  }

  async complete(interactionId: string, reply: AgentReply): Promise<void> {
    const entry = this.entries.get(interactionId)!;
    entry.status = reply.audit?.status || "success";
    entry.reply = reply.reply;
    entry.intent = reply.intent;
    entry.toolUsed = reply.toolUsed;
  }

  async fail(interactionId: string): Promise<void> {
    this.entries.get(interactionId)!.status = "failed";
  }
}

test("processes ten consecutive messages once each and suppresses a replay", async () => {
  const interactions = new InMemoryInteractionStore();
  const agentCalls: PreparedAiReplyRequest["text"][] = [];
  let requestSequence = 0;
  const service = new AiReplyService({
    conversationStore: {
      async getOrCreate() {
        return {
          id: "conversation-week9",
          source: "teams",
          userKey: "teams:week9-user",
          identityType: "teams"
        };
      }
    },
    interactionStore: interactions,
    agentResponder: {
      async reply(input) {
        agentCalls.push(input.message);
        return {
          reply: `Đã xử lý: ${input.message}`,
          intent: "general",
          toolUsed: "none",
          audit: { status: "success", totalTokens: 10 }
        };
      }
    },
    createRequestId: () => `request-${++requestSequence}`,
    now: () => 1_000
  });

  for (let index = 1; index <= 10; index += 1) {
    const result = await service.reply({
      source: "teams",
      userKey: "teams:week9-user",
      identityType: "teams",
      messageId: `message-${index}`,
      text: `Câu hỏi ${index}`
    });
    assert.equal(result.deduplicated, false);
  }

  const replay = await service.reply({
    source: "teams",
    userKey: "teams:week9-user",
    identityType: "teams",
    messageId: "message-3",
    text: "Câu hỏi 3"
  });

  assert.equal(agentCalls.length, 10);
  assert.equal(interactions.entries.size, 10);
  assert.equal(replay.deduplicated, true);
  assert.equal(replay.requestId, "request-3");
});
