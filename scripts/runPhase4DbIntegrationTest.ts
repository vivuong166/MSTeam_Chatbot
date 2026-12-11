import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import { localConversationKey } from "../src/identity/localIdentity";
import { ConversationRepository } from "../src/repositories/conversationRepository";
import { InteractionRepository } from "../src/repositories/interactionRepository";
import { MessageRepository } from "../src/repositories/messageRepository";
import { createDeduplicationKey } from "../src/utils/deduplication";
import { AiReplyService } from "../src/services/aiReplyService";
import { ChatService } from "../src/agent/chatService";
import { ConversationContextRepository } from "../src/repositories/conversationContextRepository";

function testDatabaseUrl(): string {
  const raw = process.env.PHASE4_TEST_DATABASE_URL;
  if (!raw) throw new Error("Set PHASE4_TEST_DATABASE_URL to a dedicated local phase4_test_* database");
  const value = new URL(raw);
  const name = decodeURIComponent(value.pathname.replace(/^\//, ""));
  if (!["postgres:", "postgresql:"].includes(value.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(value.hostname.toLowerCase()) ||
      !/^phase4_test_[a-z0-9_]+$/.test(name)) {
    throw new Error("Refusing to run outside a dedicated local phase4_test_* database");
  }
  return raw;
}

async function migration(filename: string): Promise<string> {
  return readFile(path.resolve(process.cwd(), "src/db/migrations", filename), "utf8");
}

async function main(): Promise<void> {
  const db = new Pool({ connectionString: testDatabaseUrl() });
  let client: PoolClient | undefined;
  const legacyId = randomUUID();
  const legacyMessageUser = `phase4-test-legacy:${randomUUID()}`;
  const legacyCollision = localConversationKey("teams", `collision:${randomUUID()}`, "agent");
  let legacyCreated = false;
  let inTransaction = false;
  try {
    client = await db.connect();
    await client.query(await migration("002_conversations_and_interactions.sql"));
    // Insert rows before migration to prove they remain quarantined.
    await client.query("INSERT INTO conversations (id, source, user_key, identity_type) VALUES ($1, 'teams', $2, 'teams')", [legacyId, legacyCollision]);
    legacyCreated = true;
    await client.query("INSERT INTO messages (user_id, role, content) VALUES ($1, 'user', 'legacy-message')", [legacyMessageUser]);
    const scopeMigration = await migration("004_local_identity_scope.sql");
    await client.query(scopeMigration);
    await client.query(scopeMigration); // Must be safe to rerun.
    const contextMigration = await migration("005_conversation_context.sql");
    await client.query(contextMigration);
    await client.query(contextMigration);
    const legacy = await client.query<{ identity_scope: string }>("SELECT identity_scope FROM conversations WHERE id=$1", [legacyId]);
    assert.equal(legacy.rows[0].identity_scope, "legacy");

    await client.query("BEGIN");
    inTransaction = true;
    const database = client as unknown as Pick<Pool, "query">;
    const conversations = new ConversationRepository(database);
    const messages = new MessageRepository(database);
    const interactions = new InteractionRepository(database);
    const contexts = new ConversationContextRepository(database);
    const suffix = randomUUID();
    const sourceKey = `same-name:${suffix}`;
    const a = await conversations.getOrCreate("teams", localConversationKey("teams", sourceKey, "agent"), "anonymous");
    const b = await conversations.getOrCreate("teams", localConversationKey("teams", `same-name-other:${suffix}`, "agent"), "anonymous");
    const api = await conversations.getOrCreate("api", localConversationKey("api", sourceKey, "agent"), "anonymous");
    const manual = await conversations.getOrCreate("teams", localConversationKey("teams", sourceKey, "transcript"), "anonymous");
    assert.equal(new Set([a.id, b.id, api.id, manual.id]).size, 4);
    assert.equal(a.identityType, "anonymous");
    assert.equal((await conversations.getOrCreate("teams", localConversationKey("teams", sourceKey, "agent"), "anonymous")).id, a.id);
    await assert.rejects(conversations.getOrCreate("teams", legacyCollision, "anonymous"), /legacy data/);
    await assert.rejects(conversations.getOrCreate("teams", "arbitrary", "teams"), /cannot assert/);

    await messages.add(a.id, "user", "A only");
    await messages.add(b.id, "user", "B only");
    await messages.add(api.id, "user", "API only");
    await messages.add(manual.id, "assistant", "manual only");
    // A legacy row that resembles a new user_id must never enter conversation history.
    await client.query("INSERT INTO messages (user_id, role, content) VALUES ($1, 'user', 'legacy-spoof')", [`conversation:${a.id}`]);
    assert.deepEqual((await messages.getRecent(a.id)).map(row => row.content), ["A only"]);
    assert.deepEqual((await messages.getRecent(b.id)).map(row => row.content), ["B only"]);
    assert.deepEqual((await messages.getRecent(api.id)).map(row => row.content), ["API only"]);
    assert.deepEqual((await messages.getRecent(manual.id)).map(row => row.content), ["manual only"]);
    await contexts.save(a.id, { courses: ["IT4060"] });
    await contexts.save(b.id, { courses: ["IT4735"] });
    assert.deepEqual(await contexts.get(a.id), { courses: ["IT4060"] });
    assert.deepEqual(await contexts.get(b.id), { courses: ["IT4735"] });
    assert.equal(await contexts.get(manual.id), undefined);

    const start = async (conversationId: string) => interactions.start({
      requestId: randomUUID(), conversationId, source: "teams", sourceMessageId: "same-id",
      deduplicationKey: createDeduplicationKey({ source: "teams", userKey: conversationId, messageId: "same-id", text: "same" }),
      userMessage: "same"
    });
    const first = await start(a.id), second = await start(b.id), replay = await start(a.id);
    assert.equal(first.kind, "started"); assert.equal(second.kind, "started"); assert.equal(replay.kind, "duplicate");
    if (first.kind !== "started" || second.kind !== "started") throw new Error("Unexpected duplicate");
    await client.query(`UPDATE chat_interactions SET status='success', tool_name='csv_catalog',
      tool_response_summary='{"courseCode":"IT4060"}'::jsonb, total_tokens=20 WHERE id=$1`, [first.interactionId]);
    await client.query("UPDATE chat_interactions SET status='success', total_tokens=30 WHERE id=$1", [second.interactionId]);
    assert.equal(await interactions.lastCsvCourse(a.id), "IT4060");
    assert.equal(await interactions.lastCsvCourse(b.id), undefined);
    assert.equal(await interactions.getDailyTotalTokens(a.id), 20);
    assert.equal(await interactions.getDailyTotalTokens(b.id), 30);
    await client.query("UPDATE chat_interactions SET status='rate_limited' WHERE id=$1", [first.interactionId]);
    assert.equal(await interactions.getDailyTotalTokens(a.id), 20);

    // Exercise the real CSV router and follow-up logic with two independent conversations.
    const chat = new ChatService({ messageRepository: messages,
      contextStore: contexts, lastCsvCourse: conversationId => interactions.lastCsvCourse(conversationId) });
    const replies = new AiReplyService({ conversationStore: conversations, interactionStore: interactions, agentResponder: chat });
    const firstPerson = { source: "teams" as const, userKey: `dialog-a:${suffix}`, identityType: "anonymous" as const };
    const secondPerson = { ...firstPerson, userKey: `dialog-b:${suffix}` };
    const firstCourse = await replies.reply({ ...firstPerson, messageId: "same-1", text: "/csv IT4060" });
    const secondCourse = await replies.reply({ ...secondPerson, messageId: "same-1", text: "/csv IT4735" });
    assert.match(firstCourse.agentReply.reply, /IT4060/);
    assert.match(secondCourse.agentReply.reply, /IT4735/);
    const firstFollowUp = await replies.reply({ ...firstPerson, messageId: "same-2", text: "Thế còn tín chỉ học tập?" });
    const secondFollowUp = await replies.reply({ ...secondPerson, messageId: "same-2", text: "Thế còn tín chỉ học tập?" });
    assert.match(firstFollowUp.agentReply.reply, /IT4060/);
    assert.match(secondFollowUp.agentReply.reply, /IT4735/);
    assert.equal(firstFollowUp.deduplicated, false);
    assert.equal(secondFollowUp.deduplicated, false);
    const selection = await replies.reply({ ...firstPerson, messageId: "program-1", text: "Chọn chương trình Kỹ thuật Máy tính" });
    assert.match(selection.agentReply.reply, /Đã chọn Kỹ thuật Máy tính/);
    const scope = await replies.reply({ ...firstPerson, messageId: "program-2", text: "IT3030 là điều kiện của môn nào?" });
    assert.match(scope.agentReply.reply, /trả lời 1 hoặc 2/i);
    const scopeAnswer = await replies.reply({ ...firstPerson, messageId: "program-3", text: "1" });
    assert.match(scopeAnswer.agentReply.reply, /Phạm vi môn đích: Kỹ thuật Máy tính/);
    const otherScope = await replies.reply({ ...secondPerson, messageId: "program-4", text: "IT3030 là điều kiện của môn nào trong chương trình của em?" });
    assert.match(otherScope.agentReply.reply, /chọn chương trình và phiên bản/i);

    // Verify model-understanding usage is persisted and charged to the correct conversation.
    const semantic = new ChatService({ messageRepository: messages, contextStore: contexts,
      lastCsvCourse: conversationId => interactions.lastCsvCourse(conversationId), useGeminiUnderstanding: true,
      runtimeSettingsProvider: { async getRuntimeSettings() { return { autoReply: true, testOnly: true,
        responseProfile: "standard", maxOutputTokens: 2048, dailyTokenLimitPerUser: 20000, dailyTokenLimitGlobal: 0 }; } },
      tokenBudget: { async canGenerate(id, limit = 20000, pending = 0) {
        return (await interactions.getDailyTotalTokens(id)) + pending < limit;
      } },
      geminiClient: { async generate() { return { ok: true, modelName: "integration-model",
        reply: JSON.stringify({ intent: "reverse", fields: [], courseName: null, refersToCurrentCourse: false,
          scope: "unspecified", programName: null, moduleName: null }),
        usage: { promptTokens: 12, completionTokens: 5, thinkingTokens: 3, totalTokens: 20 } }; } } });
    const semanticReplies = new AiReplyService({ conversationStore: conversations, interactionStore: interactions, agentResponder: semantic });
    const thirdPerson = { ...firstPerson, userKey: `dialog-semantic:${suffix}` };
    const interpreted = await semanticReplies.reply({ ...thirdPerson, messageId: "understanding-1", text: "Những học phần nào cần IT3030?" });
    assert.equal(interpreted.agentReply.understandingMode, "gemini");
    assert.match(interpreted.agentReply.reply, /IT4210/);
    assert.equal(interpreted.agentReply.audit?.totalTokens, 20);
    const semanticConversation = await conversations.getOrCreate("teams", localConversationKey("teams", thirdPerson.userKey, "agent"), "anonymous");
    assert.equal(await interactions.getDailyTotalTokens(semanticConversation.id), 20);
    const semanticReplay = await semanticReplies.reply({ ...thirdPerson, messageId: "understanding-1", text: "Những học phần nào cần IT3030?" });
    assert.equal(semanticReplay.deduplicated, true);
    assert.equal(await interactions.getDailyTotalTokens(semanticConversation.id), 20);
    await client.query("ROLLBACK");
    inTransaction = false;
    console.log("PostgreSQL checks passed: local identity, conversation context, pending choices, quota and idempotent migrations");
  } finally {
    if (client) {
      if (inTransaction) await client.query("ROLLBACK").catch(() => undefined);
      if (legacyCreated) {
        await client.query("DELETE FROM messages WHERE user_id = $1", [legacyMessageUser]);
        await client.query("DELETE FROM conversations WHERE id = $1", [legacyId]);
      }
      client.release();
    }
    await db.end();
  }
}

void main().catch(error => { console.error("Phase 4 database test failed:", error instanceof Error ? error.message : "unknown error"); process.exitCode = 1; });
