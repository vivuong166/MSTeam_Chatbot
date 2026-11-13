import assert from "node:assert/strict";
import { randomUUID } from "crypto";
import { pool } from "../src/db/pool";
import { conversationRepository } from "../src/repositories/conversationRepository";
import { interactionRepository } from "../src/repositories/interactionRepository";
import { createDeduplicationKey } from "../src/utils/deduplication";

async function main(): Promise<void> {
  const userKey = `week9-db-test:${randomUUID()}`;
  let conversationId: string | undefined;

  try {
    const conversation = await conversationRepository.getOrCreate("api", userKey, "anonymous");
    conversationId = conversation.id;
    const sourceMessageId = `week9-message:${randomUUID()}`;
    const deduplicationKey = createDeduplicationKey({
      source: "api",
      userKey,
      messageId: sourceMessageId,
      text: "Week 9 database integration test"
    });
    const requestId = randomUUID();
    const started = await interactionRepository.start({
      requestId,
      conversationId,
      source: "api",
      sourceMessageId,
      deduplicationKey,
      userMessage: "Week 9 database integration test"
    });

    assert.equal(started.kind, "started");
    if (started.kind !== "started") {
      throw new Error("Không thể tạo interaction test");
    }

    await interactionRepository.complete(started.interactionId, {
      reply: "Week 9 integration reply",
      intent: "general",
      toolUsed: "none",
      audit: {
        status: "success",
        finalPrompt: { test: true },
        modelName: "integration-test",
        promptTokens: 11,
        completionTokens: 6,
        totalTokens: 17
      }
    }, 25);

    const duplicate = await interactionRepository.start({
      requestId: randomUUID(),
      conversationId,
      source: "api",
      sourceMessageId,
      deduplicationKey,
      userMessage: "Week 9 database integration test"
    });
    assert.equal(duplicate.kind, "duplicate");
    if (duplicate.kind === "duplicate") {
      assert.equal(duplicate.interaction.requestId, requestId);
      assert.equal(duplicate.interaction.reply, "Week 9 integration reply");
    }

    const usage = await interactionRepository.getDailyTotalTokens(conversationId);
    assert.equal(usage, 17);
    console.log("Week 9 database integration test passed");
  } finally {
    if (conversationId) {
      await pool.query("DELETE FROM chat_interactions WHERE conversation_id = $1", [conversationId]);
      await pool.query("DELETE FROM conversations WHERE id = $1", [conversationId]);
    }
    await pool.end();
  }
}

void main().catch((error) => {
  console.error("Week 9 database integration test failed", error);
  process.exitCode = 1;
});
