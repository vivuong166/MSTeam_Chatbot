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
          identityType: "anonymous"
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
      identityType: "anonymous",
      messageId: `message-${index}`,
      text: `Câu hỏi ${index}`
    });
    assert.equal(result.deduplicated, false);
  }

  const replay = await service.reply({
    source: "teams",
    userKey: "teams:week9-user",
    identityType: "anonymous",
    messageId: "message-3",
    text: "Câu hỏi 3"
  });

  assert.equal(agentCalls.length, 10);
  assert.equal(interactions.entries.size, 10);
  assert.equal(replay.deduplicated, true);
  assert.equal(replay.requestId, "request-3");
});

test("separates local sources and senders, including identical message IDs", async () => {
  const interactions = new InMemoryInteractionStore();
  const conversations = new Map<string, string>();
  const identities: string[] = [];
  let request = 0;
  const service = new AiReplyService({
    conversationStore: { async getOrCreate(source, key, identityType) {
      assert.equal(identityType, "anonymous");
      const scope = `${source}:${key}`;
      if (!conversations.has(scope)) conversations.set(scope, `conversation-${conversations.size + 1}`);
      return { id: conversations.get(scope)!, source, userKey: key, identityType };
    } },
    interactionStore: interactions,
    agentResponder: { async reply(input) {
      identities.push(input.userId);
      return { reply: `reply-${input.userId}`, intent: "course_search", toolUsed: "none" };
    } },
    createRequestId: () => `request-${++request}`,
    now: () => 1000
  });
  const input = { source: "teams" as const, userKey: "same-key", identityType: "anonymous" as const,
    messageId: "same-message", text: "same content" };
  const a = await service.reply(input);
  const b = await service.reply({ ...input, userKey: "different-person" });
  const api = await service.reply({ ...input, source: "api" });
  const again = await service.reply(input);
  assert.deepEqual([a.deduplicated, b.deduplicated, api.deduplicated, again.deduplicated], [false, false, false, true]);
  assert.equal(new Set(identities).size, 3);
  assert.equal(again.agentReply.reply, a.agentReply.reply);
  assert.notEqual(a.agentReply.reply, b.agentReply.reply);
  assert.notEqual(a.agentReply.reply, api.agentReply.reply);
});
