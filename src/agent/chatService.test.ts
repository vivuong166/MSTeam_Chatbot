import assert from "node:assert/strict";
import test from "node:test";
import { ChatService } from "./chatService";
import { renderDiscovery } from "../../rag/search";
import { CsvCatalog, replyFromCsv } from "../services/csvCatalog";
import { mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ChatMessage, ChatRole } from "../domain/chat";
import type { CourseSearchResult } from "../domain/course";
import type { GenerationOptions, GenerationResult } from "../services/geminiClient";
import { ToolHubError } from "../services/toolhubClient";
import { conditionTreeSvgStore } from "../services/treeImageStore";
import type { BotRuntimeSettings } from "../control/botControlService";
import type { ConversationContext, ConversationContextStore } from "../repositories/conversationContextRepository";

const course: CourseSearchResult = {
  courseCode: "IT4735",
  name: "Hệ nhúng",
  credits: "3",
  tuitionCredits: null,
  duration: null,
  managingFaculty: null,
  prerequisites: "IT3030/IT3010",
  objectives: null,
  content: null,
  englishName: null
};

class FakeMessageRepository {
  public readonly saved: Array<{ userId: string; role: ChatRole; content: string }> = [];

  async getRecent(): Promise<ChatMessage[]> {
    return [];
  }

  async add(userId: string, role: ChatRole, content: string): Promise<void> {
    this.saved.push({ userId, role, content });
  }
}

class FakeContextStore implements ConversationContextStore {
  readonly entries = new Map<string, ConversationContext>();
  async get(id: string): Promise<ConversationContext | undefined> {
    const value = this.entries.get(id);
    return value ? JSON.parse(JSON.stringify(value)) as ConversationContext : undefined;
  }
  async save(id: string, value: ConversationContext): Promise<void> {
    this.entries.set(id, JSON.parse(JSON.stringify(value)) as ConversationContext);
  }
}

class FakeGeminiClient {
  public calls: Array<{ history: ChatMessage[]; message: string; options?: GenerationOptions }> = [];

  async generate(
    history: ChatMessage[],
    message: string,
    options?: GenerationOptions
  ): Promise<GenerationResult> {
    this.calls.push({ history, message, options });
    return { ok: true, reply: "Phản hồi từ Gemini" };
  }
}

const runtimeSettings: BotRuntimeSettings = {
  autoReply: true,
  testOnly: false,
  responseProfile: "standard",
  maxOutputTokens: 2048,
  dailyTokenLimitPerUser: 20_000,
  dailyTokenLimitGlobal: 0
};

function settingsProvider(overrides: Partial<BotRuntimeSettings> = {}) {
  return {
    async getRuntimeSettings(): Promise<BotRuntimeSettings> {
      return { ...runtimeSettings, ...overrides };
    }
  };
}

class FakeToolHubClient {
  public calls: string[] = [];
  public dependencyTreeCalls: string[] = [];
  public groupTreeCalls: string[][] = [];

  constructor(private readonly results: CourseSearchResult[]) {}

  async searchCourses(query: string): Promise<CourseSearchResult[]> {
    this.calls.push(query);
    return this.results;
  }

  async getCourseDependencyTree(courseCode: string): Promise<{ courseCode: string; url: string }> {
    this.dependencyTreeCalls.push(courseCode);
    return { courseCode, url: `https://api.toolhub.app/hust/hocphan/${courseCode}?type=png` };
  }

  async getCourseGroupDependencyTree(courseCodes: string[]): Promise<{ courseCodes: string[]; png: Buffer }> {
    this.groupTreeCalls.push(courseCodes);
    return { courseCodes, png: Buffer.from([0x89, 0x50, 0x4e, 0x47]) };
  }
}

function createService(results: CourseSearchResult[]) {
  const messages = new FakeMessageRepository();
  const gemini = new FakeGeminiClient();
  const toolHub = new FakeToolHubClient(results);
  const contexts = new FakeContextStore();
  const service = new ChatService({
    messageRepository: messages,
    contextStore: contexts, lastCsvCourse: async () => undefined,
    geminiClient: gemini,
    toolHubClient: toolHub,
    runtimeSettingsProvider: settingsProvider()
  });
  return { service, messages, gemini, toolHub, contexts };
}

test("keeps one course across condition, tree, reverse and greeting follow-ups", async () => {
  const { service } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "follow-a", message });
  assert.match((await ask("CSV: IT4060")).reply, /IT4060/);
  await ask("Xin chào");
  const conditions = await ask("Điều kiện thì sao?");
  assert.match(conditions.reply, /IT4060/);
  assert.match((await ask("Trước môn này em cần học gì?")).reply, /Học phần điều kiện:/);
  const tree = await ask("Vẽ cây môn này");
  assert.equal(tree.intent, "course_dependency_tree");
  assert.match(tree.reply, /\.svg/);
  const reverse = await ask("Môn này là điều kiện của môn nào?");
  assert.equal(reverse.toolUsed, "csv_catalog");
  assert.match(reverse.reply, /IT4060/);
});

test("asks which course after comparison and resumes the pending tree request", async () => {
  const { service } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "follow-group", message });
  await ask("So sánh tín chỉ IT4060 và IT4735");
  const clarification = await ask("Vẽ cây môn này");
  assert.match(clarification.reply, /IT4060/);
  assert.match(clarification.reply, /IT4735/);
  const chosen = await ask("IT4735");
  assert.equal(chosen.intent, "course_dependency_tree");
  const id = chosen.courseLinks?.[0]?.match(/\/([^/]+)\.svg$/)?.[1];
  assert.ok(id);
  assert.match(conditionTreeSvgStore.get(id)?.toString("utf8") || "", /IT4735/);
});

test("keeps separate course context for each conversation and clears it on request", async () => {
  const { service } = createService([]);
  const ask = (id: string, message: string) => service.reply({ userId: "same-test", conversationId: id, message });
  await ask("local-a", "CSV: IT4060");
  await ask("local-b", "CSV: IT4735");
  await ask("local-a", "Xin chào");
  assert.match((await ask("local-a", "Điều kiện thì sao?")).reply, /IT4060/);
  assert.match((await ask("local-b", "Điều kiện thì sao?")).reply, /IT4735/);
  assert.match((await ask("local-a", "Xóa ngữ cảnh")).reply, /Đã xóa ngữ cảnh/);
  assert.match((await ask("local-a", "Điều kiện thì sao?")).reply, /mã hoặc tên môn/);
  assert.match((await ask("local-b", "Điều kiện thì sao?")).reply, /IT4735/);
});

test("remembers a selected program, asks reverse-query scope and honors both choices", async () => {
  const { service, contexts } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "program-a", message });
  assert.match((await ask("Chọn chương trình Kỹ thuật Máy tính")).reply, /Đã chọn Kỹ thuật Máy tính/);
  const question = "IT3030 là điều kiện của môn nào?";
  assert.match((await ask(question)).reply, /trả lời 1 hoặc 2/i);
  const selected = await ask("1");
  assert.match(selected.reply, /Phạm vi môn đích: Kỹ thuật Máy tính/);
  assert.match(selected.reply, /IT4735/);
  assert.match((await ask(question)).reply, /trả lời 1 hoặc 2/i);
  assert.match((await ask("2")).reply, /Phạm vi môn đích: toàn bộ snapshot CSV/);
  assert.match((await ask("Chọn module An toàn thông tin")).reply, /Đã chọn.*An toàn thông tin/);
  assert.match((await ask(question)).reply, /module.*An toàn thông tin/);
  assert.match((await ask("1")).reply, /Phạm vi môn đích:.*An toàn thông tin/);
  assert.match((await ask("CSV: IT3283")).reply, /IT3283/);
  const programs = await ask("IT3283 thuộc chương trình nào?");
  assert.match(programs.reply, /Việt-Nhật/);
  assert.match(programs.reply, /Việt-Pháp/);
  assert.match((await ask("Đổi chương trình Công nghệ thông tin Việt-Nhật")).reply, /Đã chọn.*Việt-Nhật/);
  assert.equal(contexts.entries.get("program-a")?.program?.moduleName, undefined);
});

test("uses the displayed condition context for a hypothetical follow-up", async () => {
  const { service } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "scenario-followup", message });
  await ask("IT3030 là điều kiện của môn nào?");
  const result = await ask("Nếu tôi học IT3083 rồi thì sao?");
  assert.match(result.reply, /IT4735/);
  assert.match(result.reply, /đã đáp ứng điều kiện học phần/);
  assert.match(result.reply, /giả định/i);
});

test("keeps the same course condition after asking another field", async () => {
  const { service } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "scenario-field", message });
  await ask("Điều kiện IT4735 là gì?");
  await ask("Còn tín chỉ học phí?");
  assert.match((await ask("Nếu tôi học IT3083 rồi thì sao?")).reply, /đã đáp ứng điều kiện học phần của IT4735/);
});

test("asks which displayed course when a hypothetical matches several, and accepts a short choice", async () => {
  const { service } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "scenario-choice", message });
  await ask("IT3030 là điều kiện của môn nào?");
  const question = await ask("Nếu tôi học IT3030 rồi thì sao?");
  assert.match(question.reply, /muốn kiểm tra điều kiện của môn nào/i);
  assert.match(question.reply, /IT4210/);
  assert.match((await ask("IT4210")).reply, /IT4210.*đã được đáp ứng|đã đáp ứng.*IT4210/);
});

test("does not treat a hypothetical studied course as a passed prerequisite", async () => {
  const { service } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "scenario-prerequisite", message });
  await ask("Điều kiện ET2070 là gì?");
  const result = await ask("Nếu tôi học MI1141 rồi thì sao?");
  assert.match(result.reply, /MI1141 \(học và đạt trước\)/);
  assert.doesNotMatch(result.reply, /đã đáp ứng điều kiện học phần/);
});

test("keeps hypothetical targets isolated and clears them when the program changes", async () => {
  const { service } = createService([]);
  const ask = (id: string, message: string) => service.reply({ userId: "test", conversationId: id, message });
  await ask("scenario-a", "IT3030 là điều kiện của môn nào?");
  await ask("scenario-b", "Điều kiện ET2070 là gì?");
  assert.match((await ask("scenario-a", "Nếu tôi học IT3083 rồi thì sao?")).reply, /IT4735/);
  assert.doesNotMatch((await ask("scenario-b", "Nếu tôi học IT3083 rồi thì sao?")).reply, /đã đáp ứng điều kiện học phần của IT4735/);
  await ask("scenario-a", "Chọn chương trình Kỹ thuật Máy tính");
  assert.doesNotMatch((await ask("scenario-a", "Nếu tôi học IT3083 rồi thì sao?")).reply, /đã đáp ứng điều kiện học phần của IT4735/);
});

test("distinguishes a one-question program filter from a remembered selection", async () => {
  const { service, contexts, messages } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "temporary-program", message });

  const lookup = await ask("IT4735 của chương trình Kỹ thuật máy tính");
  assert.match(lookup.reply, /IT4735/);
  assert.match(lookup.reply, /chỉ dùng cho lượt này/);
  assert.match(lookup.reply, /Chọn chương trình/);
  assert.equal(messages.saved.at(-1)?.content, lookup.reply);
  assert.equal(contexts.entries.get("temporary-program")?.program, undefined);

  const question = "IT3030 là điều kiện của môn nào?";
  const namedReverse = await ask("IT3030 là điều kiện của môn nào trong chương trình Kỹ thuật Máy tính?");
  assert.match(namedReverse.reply, /Phạm vi môn đích: Kỹ thuật Máy tính/);
  assert.match(namedReverse.reply, /chỉ dùng cho lượt này/);
  const namedTree = await ask("Vẽ cây IT4735 trong chương trình Kỹ thuật Máy tính");
  assert.match(namedTree.reply, /\.svg/);
  assert.match(namedTree.reply, /chỉ dùng cho lượt này/);
  assert.equal(contexts.entries.get("temporary-program")?.program, undefined);
  const withoutSelection = await ask(question);
  assert.match(withoutSelection.reply, /Phạm vi môn đích: toàn bộ snapshot CSV/);
  assert.match(withoutSelection.reply, /chưa chọn chương trình/);

  await ask("Chọn chương trình Kỹ thuật Máy tính");
  const temporaryOtherProgram = await ask("IT4735 của chương trình Công nghệ thông tin Việt-Nhật");
  assert.match(temporaryOtherProgram.reply, /chỉ dùng cho lượt này/);
  assert.equal(contexts.entries.get("temporary-program")?.program?.name, "Kỹ thuật Máy tính");
  const withSelection = await ask(question);
  assert.match(withSelection.reply, /1\. Kỹ thuật Máy tính/);
  assert.match(withSelection.reply, /2\. Toàn bộ snapshot CSV/);
});

test("does not share a chosen program between conversations", async () => {
  const { service } = createService([]);
  const ask = (id: string, message: string) => service.reply({ userId: "test", conversationId: id, message });
  await ask("program-isolated-a", "Chọn chương trình Kỹ thuật Máy tính");
  const other = await ask("program-isolated-b", "IT3030 là điều kiện của môn nào trong chương trình của em?");
  assert.match(other.reply, /chọn chương trình và phiên bản/i);
  const resumed = await ask("program-isolated-b", "Kỹ thuật Máy tính");
  assert.match(resumed.reply, /Phạm vi môn đích: Kỹ thuật Máy tính/);
  const first = await ask("program-isolated-a", "IT3030 là điều kiện của môn nào trong chương trình của em?");
  assert.match(first.reply, /Phạm vi môn đích: Kỹ thuật Máy tính/);
  const moduleFilter = await ask("program-isolated-a", "IT3030 là điều kiện của môn nào trong module An toàn thông tin?");
  assert.match(moduleFilter.reply, /Phạm vi môn đích:.*An toàn thông tin/);
  const explicitProgram = await ask("program-isolated-a", "IT3030 là điều kiện của tất cả môn nào trong chương trình Kỹ thuật Máy tính?");
  assert.match(explicitProgram.reply, /Phạm vi môn đích: Kỹ thuật Máy tính/);
});

test("asks for an ambiguous program and resolves an exact choice", async () => {
  const { service, contexts } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "program-choice", message });
  const ambiguous = await ask("Chọn chương trình Khoa học");
  assert.match(ambiguous.reply, /chọn chương trình và phiên bản/i);
  assert.equal(contexts.entries.get("program-choice")?.program, undefined);
  const chosen = await ask("Khoa học Máy tính");
  assert.match(chosen.reply, /Đã chọn Khoa học Máy tính/);
  assert.equal(contexts.entries.get("program-choice")?.program?.name, "Khoa học Máy tính");
});

test("asks for the missing module instead of silently using the whole program", async () => {
  const { service } = createService([]);
  const ask = (id: string, message: string) => service.reply({ userId: "test", conversationId: id, message });
  await ask("module-a", "Chọn chương trình Kỹ thuật Máy tính");
  assert.match((await ask("module-a", "IT3030 là điều kiện của môn nào trong module của em?")).reply, /chọn.*module/i);
  assert.match((await ask("module-a", "An toàn thông tin")).reply, /Phạm vi môn đích:.*An toàn thông tin/);
  assert.match((await ask("module-b", "IT3030 là điều kiện của môn nào trong module của em?")).reply, /chọn chương trình/i);
  assert.match((await ask("module-b", "Kỹ thuật Máy tính")).reply, /chọn.*module/i);
  assert.match((await ask("module-b", "An toàn thông tin")).reply, /Phạm vi môn đích:.*An toàn thông tin/);
});

test("keeps turn order within a conversation and does not reuse a previous course after an invalid code", async () => {
  const { service } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "ordered-a", message });
  const [lookup, followUp] = await Promise.all([ask("CSV: IT4060"), ask("Điều kiện thì sao?")]);
  assert.match(lookup.reply, /IT4060/);
  assert.match(followUp.reply, /IT4060/);
  assert.match((await ask("CSV: IT999999")).reply, /Chưa tìm thấy/);
  assert.match((await ask("Điều kiện thì sao?")).reply, /mã hoặc tên môn/);
});

test("asks for a course selection after an ambiguous name and resumes the same lookup", async () => {
  const { service, contexts } = createService([]);
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "ambiguous-name", message });
  assert.match((await ask("/csv ky thuat lap trinh")).reply, /chọn mã môn/i);
  const pending = contexts.entries.get("ambiguous-name")?.pending;
  assert.equal(pending?.kind, "course");
  if (pending?.kind !== "course") return;
  const selected = await ask(pending.candidates[0]);
  assert.match(selected.reply, new RegExp(pending.candidates[0]));
  assert.equal(contexts.entries.get("ambiguous-name")?.courses[0], pending.candidates[0]);
});

test("explicit CSV lookup uses the real snapshot, records memory and labels its source", async () => {
  const { service, messages, gemini, toolHub } = createService([]);
  const lookup = (message: string) => service.reply({ userId: "catalog-test", conversationId: "test-conversation", message });
  const course = await lookup("CSV: 1dl242");
  assert.equal(course.toolUsed, "csv_catalog");
  assert.equal(course.audit?.status, "success");
  assert.match(course.reply, /26\/10\/2026/);
  assert.match(course.reply, /Advanced Software Design/);
  assert.match(course.reply, /Học phần điều kiện: Chưa có thông tin/);
  assert.match((await lookup("/csv ky thuat lap trinh")).reply, /31 học phần/);
  assert.match((await lookup("/csv __absent__")).reply, /Chưa tìm thấy/);
  assert.match((await lookup("/csv")).reply, /Gửi \/csv/);
  assert.equal(messages.saved.length, 8);
  assert.equal(gemini.calls.length, 0);
  assert.equal(toolHub.calls.length, 0);
});

test("does not persist a conversation under a caller-supplied user ID", async () => {
  const { service, messages } = createService([]);
  await service.reply({ userId: "untrusted-user-id", message: "Chào" });
  assert.deepEqual(messages.saved, []);
});

const indexedCourse = {
  code: "IT4160", name: "Vi xử lý", field: "Mục tiêu", excerpt: "Lập trình giao tiếp và điều khiển các thiết bị."
};
const evidence = { source: "courses.20261026 1.csv", date: "2026-10-26", hits: [indexedCourse] };

test("discards model-written unsupported claims while preserving catalog excerpts", () => {
  const result = renderDiscovery('[{"code":"IT4160","reason":"IT9999 là tiên quyết và có 99 tín chỉ"}]', evidence);
  assert.ok(result.includes(indexedCourse.excerpt));
  assert.doesNotMatch(result, /IT9999|99 tín chỉ/);
});

test("answers natural tuition questions and follows up about academic credits in the same conversation", async () => {
  const gemini = new FakeGeminiClient();
  const service = new ChatService({
    messageRepository: new FakeMessageRepository(), runtimeSettingsProvider: settingsProvider(), contextStore: new FakeContextStore(),
    geminiClient: gemini, lastCsvCourse: async id => id === "conversation-a" ? "IT4060" : undefined
  });
  const ask = (message: string, conversationId = "conversation-a") =>
    service.reply({ userId: "demo", conversationId, message });
  const first = await ask("/csv tín chỉ học phí của môn IT4060");
  assert.match(first.reply, /IT4060 — Lập trình mạng có 3 tín chỉ học phí/);
  assert.equal((first.audit?.toolResponseSummary as {courseCode: string}).courseCode, "IT4060");
  assert.match((await ask("Thế còn số tín chỉ?")).reply, /2 tín chỉ học tập/);
  for (const question of ["thế còn tín chỉ học tập", "vay con TC hoc tap cua mon do thi sao?"]) {
    const followUp = await ask(question);
    assert.equal(followUp.toolUsed, "csv_catalog");
    assert.match(followUp.reply, /IT4060 — Lập trình mạng có 2 tín chỉ học tập/);
  }
  assert.match((await ask("/csv mon it4060 hoc may tin chi?")).reply, /2 tín chỉ học tập/);
  assert.match((await ask("/csv thế còn số tín chỉ?", "conversation-b")).reply, /Bạn muốn hỏi về học phần nào/);
  const noContext = await ask("thế còn tín chỉ học tập", "conversation-b");
  assert.equal(noContext.toolUsed, "none");
  assert.match(noContext.reply, /mã hoặc tên môn/);
  assert.equal(gemini.calls.length, 0);
});

test("course discovery generates with isolated evidence and records the original citation and usage", async () => {
  const messages = new FakeMessageRepository();
  const service = new ChatService({
    discover: async query => { assert.equal(query, "vi xử lý"); return evidence; },
    messageRepository: messages, runtimeSettingsProvider: settingsProvider(), contextStore: new FakeContextStore(), lastCsvCourse: async () => undefined,
    tokenBudget: { async canGenerate() { return true; } },
    geminiClient: { async generate(history, prompt, options) {
      assert.deepEqual(history, []);
      assert.equal(options?.purpose, "discovery");
      assert.deepEqual(JSON.parse(prompt).evidence, evidence.hits);
      return { ok: true, reply: '[{"code":"IT4160","reason":"Có nội dung lập trình giao tiếp."}]',
        usage: { totalTokens: 12, promptTokens: 10, completionTokens: 2, thinkingTokens: 0 } };
    } }
  });
  const result = await service.reply({ userId: "demo", conversationId: "demo", message: "Tìm môn: vi xử lý" });
  assert.equal(result.toolUsed, "course_discovery");
  assert.equal(result.audit?.totalTokens, 12);
  assert.equal(result.audit?.finalPrompt, undefined);
  assert.ok(result.reply.includes(indexedCourse.excerpt));
  assert.ok(result.reply.includes(evidence.date));
  assert.equal(messages.saved.length, 2);
  assert.throws(() => renderDiscovery('[{"code":"UNKNOWN","reason":"unknown"}]', evidence));
});

test("course discovery handles missing index, weak evidence and exhausted quota before generation", async () => {
  const gemini = new FakeGeminiClient();
  const service = new ChatService({
    discover: async query => {
      if (query === "missing") throw Error();
      return query === "weak" ? { ...evidence, hits: [] } : evidence;
    },
    messageRepository: new FakeMessageRepository(), runtimeSettingsProvider: settingsProvider(), contextStore: new FakeContextStore(), lastCsvCourse: async () => undefined,
    tokenBudget: { async canGenerate() { return false; } }, geminiClient: gemini
  });
  const lookup = (q: string) => service.reply({ userId: "demo", conversationId: "demo", message: "/rag " + q });
  assert.equal((await lookup("missing")).audit?.status, "tool_error");
  assert.match((await lookup("weak")).reply, /Chưa đủ dữ liệu/);
  const limited = await lookup("strong");
  assert.equal(limited.audit?.status, "rate_limited");
  assert.ok(limited.reply.includes(indexedCourse.excerpt));
  assert.equal(gemini.calls.length, 0);
});

test("discovery preserves verifiable excerpts when Gemini is unavailable", async () => {
  const service = new ChatService({
    discover: async () => evidence, messageRepository: new FakeMessageRepository(),
    runtimeSettingsProvider: settingsProvider(), geminiClient: { async generate() {
      return { ok: false, reply: "Lỗi kết nối", code: "MODEL_UNAVAILABLE" };
    } }
  });
  const reply = await service.reply({ userId: "demo", message: "/rag giao tiếp thiết bị" });
  assert.equal(reply.audit?.status, "model_error");
  assert.ok(reply.reply.includes(indexedCourse.excerpt));
  assert.ok(reply.reply.includes("Chưa thể tạo gợi ý đầy đủ"));
});

test("unavailable snapshot is reported and audited", async () => {
  const result = await replyFromCsv("1DL242", async () => { throw new Error("unavailable"); });
  assert.equal(result.audit?.status, "tool_error");
  assert.match(result.reply, /Chưa đọc được catalog/);
});

test("natural CSV questions preserve credits, exact codes and missing fields", async () => {
  const { service, gemini, toolHub } = createService([]);
  const ask = (message: string) => service.reply({ userId: "csv-student", message });
  assert.match((await ask("IT4060 có bao nhiêu tín chỉ?" )).reply, /2 tín chỉ học tập/);
  assert.match((await ask("IT4060 có bao nhiêu tín chỉ học phí?" )).reply, /3 tín chỉ học phí/);
  assert.match((await ask("1DL242 có bao nhiêu tín chỉ học phí?" )).reply, /0 tín chỉ học phí/);
  assert.match((await ask("Advanced Software Design học gì?" )).reply, /1DL242/);
  assert.match((await ask("Advanced Software Design" )).reply, /1DL242/);
  assert.match((await ask("Môn Advanced Software Design" )).reply, /1DL242/);
  assert.match((await ask("Cho em biết về Advanced Software Design" )).reply, /1DL242/);
  assert.match((await ask("IT4060 học kỳ mấy?" )).reply, /chưa có dữ liệu/i);
  assert.match((await ask("IT40600 có bao nhiêu tín chỉ?" )).reply, /Chưa tìm thấy/);
  const comparison = await ask("So sánh tín chỉ của IT4060 và IT4735");
  assert.match(comparison.reply, /IT4060/);
  assert.match(comparison.reply, /IT4735/);
  const partial = await ask("So sánh tín chỉ của IT4060 và IT99999");
  assert.match(partial.reply, /IT4060/);
  assert.match(partial.reply, /Chưa tìm thấy học phần it99999/);
  assert.equal(gemini.calls.length, 0);
  assert.equal(toolHub.calls.length, 0);
});

test("rejects ambiguous duplicate course codes instead of selecting the first record", async () => {
  const rows = [
    { "Mã học phần": "IT1234", "Tên học phần": "Một", "Số tín chỉ": "2" },
    { "Mã học phần": "IT1234", "Tên học phần": "Hai", "Số tín chỉ": "3" }
  ];
  const answer = await replyFromCsv("IT1234 tín chỉ", async () => ({ total: 2, results: rows }));
  assert.match(answer.reply, /xuất hiện nhiều lần/);
  assert.doesNotMatch(answer.reply, /có 2 tín chỉ/);
});

test("validates CSV structure, quoted text and refreshes the cached snapshot after a change", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "course-catalog-test-"));
  const file = path.join(dir, "courses.csv");
  try {
    const header = ["Mã học phần", "Tên học phần", "Tên tiếng anh", "Số tín chỉ", "TC học phí", "Thời lượng", "Viện Quản lý", "Học phần điều kiện", "Mục tiêu", "Nội dung"].join(",");
    await writeFile(file, `${header}\nIT1234,Điện tử,Electronics,2,0,2(2-0-0-4),TCNTT,,"Đo lường, tín hiệu","Một dòng\nvà dòng khác"\n`, "utf8");
    const catalog = new CsvCatalog(file);
    assert.equal((await catalog.search("electronics")).results[0]["Nội dung"], "Một dòng\nvà dòng khác");
    await writeFile(file, `${header}\nIT1234,Điện tử,Electronics,3,0,2(2-0-0-4),TCNTT,,,changed\n`, "utf8");
    assert.equal((await catalog.search("IT1234")).results[0]["Số tín chỉ"], "3");
    await writeFile(file, "invalid,header\na,b\n", "utf8");
    await assert.rejects(catalog.search("IT1234"));
  } finally {
    await unlink(file);
    await rmdir(dir);
  }
});

test("returns and explains the source condition without calling Gemini", async () => {
  const { service, gemini, toolHub } = createService([course]);

  const result = await service.reply({ userId: "student-1", message: "Điều kiện để học IT4735 là gì?" });

  assert.equal(result.intent, "course_search");
  assert.equal(result.toolUsed, "csv_catalog");
  assert.deepEqual(toolHub.calls, []);
  assert.equal(gemini.calls.length, 0);
  assert.match(result.reply, /\(\(IT3030\/IT3283\),IT3080\)\/IT3083/);
  assert.match(result.reply, /HOẶC/);
  assert.match(result.reply, /VÀ/);
});

test("returns all requested course fields when a question includes a condition", async () => {
  const { service, gemini } = createService([course]);
  const result = await service.reply({ userId: "student-1", message: "IT4735 có bao nhiêu tín chỉ và điều kiện học là gì?" });
  assert.match(result.reply, /Số tín chỉ: 2/);
  assert.match(result.reply, /Học phần điều kiện: \(\(IT3030\/IT3283\),IT3080\)\/IT3083/);
  assert.equal(gemini.calls.length, 0);
});

test("asks for clarification for an ambiguous course-name search without calling Gemini", async () => {
  const { service, gemini, toolHub } = createService([
    { ...course, courseCode: "IT3030", name: "Kiến trúc máy tính" },
    { ...course, courseCode: "BIT3030", name: "Kiến trúc máy tính" },
    { ...course, courseCode: "IT3030E", name: "Computer Architecture" },
    { ...course, courseCode: "IT9999", name: "Không hiển thị vì quá ba lựa chọn" }
  ]);

  const result = await service.reply({ userId: "student-1", message: "ky thuat lap trinh hoc gi?" });

  assert.equal(result.intent, "course_search");
  assert.equal(result.toolUsed, "csv_catalog");
  assert.equal(gemini.calls.length, 0);
  assert.equal(toolHub.calls.length, 0);
  assert.match(result.reply, /Tìm thấy 31 học phần/);
});

test("declines an out-of-scope question without calling Gemini or ToolHub", async () => {
  const { service, gemini, toolHub } = createService([]);

  const result = await service.reply({ userId: "student-1", message: "Giải thích REST API là gì?" });

  assert.equal(result.intent, "general");
  assert.equal(result.toolUsed, "none");
  assert.equal(toolHub.calls.length, 0);
  assert.equal(gemini.calls.length, 0);
  assert.match(result.reply, /chỉ hỗ trợ tra cứu học phần/i);
});

test("does not send out-of-scope mixed clauses into a model", async () => {
  const { service, gemini, toolHub } = createService([course]);
  const result = await service.reply({ userId: "student-1", message: "Điều kiện IT4735 là gì và viết mã Python" });
  assert.match(result.reply, /IT3030\/IT3283/);
  assert.match(result.reply, /ngoài phạm vi/);
  assert.deepEqual(toolHub.calls, []);
  assert.equal(gemini.calls.length, 0);
});

test("reports source expressions without turning alternatives into requirements", async () => {
  const { service, gemini, toolHub } = createService([course]);
  for (const message of ["IT3030 là điều kiện của môn nào?"]) {
    const result = await service.reply({ userId: "student-1", message });
    assert.match(result.reply, /IT4735/);
    assert.match(result.reply, /HOẶC/);
    assert.match(result.reply, /không suy tất cả các môn là bắt buộc/i);
    assert.equal(result.toolUsed, "csv_catalog");
  }
  assert.equal(toolHub.calls.length, 0);
  assert.equal(gemini.calls.length, 0);
});

test("distinguishes multi-level references from direct relationships", async () => {
  const { service } = createService([]);
  for (const message of [
    "IT3030 la tien quyet gian tiep cua mon nao?",
    "IT3030 la dieu kien truc tiep va gian tiep cua mon nao?",
    "Mon nao phu thuoc gian tiep IT3030?"
  ]) {
    const result = await service.reply({ userId: "student-1", message });
    assert.equal(result.toolUsed, "csv_catalog");
    assert.match(result.reply, /Tầng 1:/);
    assert.match(result.reply, /Tầng 2:/);
    assert.match(result.reply, /Đường nhiều tầng là đường tham chiếu/i);
  }
});

test("does not pass mixed instructions to CSV or discovery", async () => {
  let discoveryQuery = "";
  const { service, gemini } = createService([]);
  const result = await service.reply({ userId: "student-1", message: "/csv IT4060 và viết code" });
  assert.match(result.reply, /IT4060/);
  assert.match(result.reply, /ngoài phạm vi/);
  const discovery = new ChatService({ messageRepository: new FakeMessageRepository(), runtimeSettingsProvider: settingsProvider(),
    discover: async query => { discoveryQuery = query; return { ...evidence, hits: [] }; } });
  const ragResult = await discovery.reply({ userId: "student-1", message: "/rag cảm biến và giải thích thuật toán" });
  assert.equal(discoveryQuery, "cảm biến");
  assert.match(ragResult.reply, /ngoài phạm vi/);
  assert.equal(gemini.calls.length, 0);
});

test("does not call Gemini and records rate_limited when the daily quota is exhausted", async () => {
  const messages = new FakeMessageRepository();
  const gemini = new FakeGeminiClient();
  const service = new ChatService({
    messageRepository: messages,
    contextStore: new FakeContextStore(), lastCsvCourse: async () => undefined,
    geminiClient: gemini,
    discover: async () => evidence,
    toolHubClient: new FakeToolHubClient([course]),
    tokenBudget: { async canGenerate() { return false; } },
    runtimeSettingsProvider: settingsProvider()
  });

  const result = await service.reply({
    userId: "student-1",
    conversationId: "conversation-1",
    message: "/rag vi xử lý"
  });

  assert.equal(result.intent, "course_search");
  assert.equal(result.toolUsed, "course_discovery");
  assert.equal(result.audit?.status, "rate_limited");
  assert.equal(gemini.calls.length, 0);
  assert.ok(result.reply.includes(indexedCourse.excerpt));
});

test("blocks Gemini when the global daily budget is exhausted", async () => {
  const messages = new FakeMessageRepository();
  const gemini = new FakeGeminiClient();
  const service = new ChatService({
    messageRepository: messages,
    contextStore: new FakeContextStore(), lastCsvCourse: async () => undefined,
    geminiClient: gemini,
    discover: async () => evidence,
    toolHubClient: new FakeToolHubClient([course]),
    tokenBudget: {
      async canGenerate() { return true; },
      async canGenerateGlobally() { return false; }
    },
    runtimeSettingsProvider: settingsProvider({ dailyTokenLimitGlobal: 50_000 })
  });

  const result = await service.reply({
    userId: "student-1",
    conversationId: "conversation-1",
    message: "/rag vi xử lý"
  });

  assert.equal(result.audit?.status, "rate_limited");
  assert.equal(gemini.calls.length, 0);
  assert.ok(result.reply.includes(indexedCourse.excerpt));
});

test("returns the ToolHub PNG link when the old tree is explicitly requested", async () => {
  const { service, gemini, toolHub } = createService([]);

  const result = await service.reply({ userId: "student-1", message: "Vẽ cây ToolHub IT3030" });

  assert.equal(result.intent, "course_dependency_tree");
  assert.equal(result.toolUsed, "course_dependency_tree");
  assert.deepEqual(toolHub.dependencyTreeCalls, ["IT3030"]);
  assert.equal(gemini.calls.length, 0);
  assert.match(result.reply, /Cây phụ thuộc của IT3030: https:\/\/api\.toolhub\.app\/hust\/hocphan\/IT3030\?type=png/);
  assert.deepEqual(result.courseLinks, ["https://api.toolhub.app/hust/hocphan/IT3030?type=png"]);
});

test("creates a temporary API link after requesting a group tree with POST", async () => {
  const { service, gemini, toolHub } = createService([]);

  const result = await service.reply({
    userId: "student-1",
    message: "Vẽ cây ToolHub phụ thuộc IT3030 và IT4735"
  });

  assert.equal(result.intent, "course_group_tree");
  assert.equal(result.toolUsed, "course_group_tree");
  assert.deepEqual(toolHub.groupTreeCalls, [["IT3030", "IT4735"]]);
  assert.equal(gemini.calls.length, 0);
  assert.match(result.reply, /Cây phụ thuộc cho nhóm IT3030, IT4735 \(link có hiệu lực 15 phút\): .*\/ai\/course-trees\/[\w-]+\.png/);
  assert.equal(result.courseLinks?.length, 1);
});

test("reports a missing dependency tree without asking Gemini to guess", async () => {
  const messages = new FakeMessageRepository();
  const gemini = new FakeGeminiClient();
  const service = new ChatService({
    messageRepository: messages,
    geminiClient: gemini,
    toolHubClient: {
      async searchCourses(): Promise<CourseSearchResult[]> {
        return [];
      },
      async getCourseDependencyTree(): Promise<{ courseCode: string; url: string }> {
        throw new ToolHubError("TOOLHUB_REQUEST_FAILED", "Không tìm thấy", 404);
      },
      async getCourseGroupDependencyTree(): Promise<{ courseCodes: string[]; png: Buffer }> {
        throw new Error("not used");
      }
    },
    runtimeSettingsProvider: settingsProvider()
  });

  const result = await service.reply({ userId: "student-1", message: "Vẽ cây ToolHub IT9999" });

  assert.equal(result.intent, "course_dependency_tree");
  assert.equal(result.toolUsed, "course_dependency_tree");
  assert.match(result.reply, /không tìm thấy cây phụ thuộc/i);
  assert.equal(gemini.calls.length, 0);
});

test("creates a CSV condition tree with alternatives for a natural tree request", async () => {
  const { service, gemini, toolHub } = createService([]);
  const result = await service.reply({ userId: "student-1", message: "Vẽ cây IT4735" });
  assert.equal(result.toolUsed, "csv_catalog");
  assert.equal(gemini.calls.length, 0);
  assert.equal(toolHub.dependencyTreeCalls.length, 0);
  const id = result.courseLinks?.[0].match(/\/([\w-]+)\.svg$/)?.[1];
  assert.ok(id);
  const svg = conditionTreeSvgStore.get(id)?.toString("utf8");
  assert.ok(svg);
  assert.match(svg, /CSV 26\/10\/2026/);
  assert.match(svg, /HOẶC/);
  assert.match(svg, /VÀ/);
  assert.match(svg, /IT3030/);
  assert.match(svg, /IT3083/);
});

test("keeps out-of-program prerequisites in a tree scoped to a program", async () => {
  const { service } = createService([]);
  const result = await service.reply({ userId: "student-1", message: "Vẽ cây IT4735 trong chương trình Kỹ thuật Máy tính" });
  assert.equal(result.toolUsed, "csv_catalog");
  assert.match(result.reply, /ngoài chương trình vẫn được giữ/);
  const id = result.courseLinks?.[0].match(/\/([\w-]+)\.svg$/)?.[1];
  assert.ok(id);
  assert.match(conditionTreeSvgStore.get(id)?.toString("utf8") || "", /IT3283/);
});

test("explains forward conditions over multiple levels without flattening alternatives", async () => {
  const { service, gemini } = createService([]);
  const result = await service.reply({ userId: "catalog-test", message: "Điều kiện của IT4735 qua 2 tầng" });
  assert.equal(result.toolUsed, "csv_catalog");
  assert.match(result.reply, /Tầng 1, IT4735/);
  assert.match(result.reply, /Tầng 2,/);
  assert.match(result.reply, /HOẶC/);
  assert.match(result.reply, /không suy tất cả các môn xuất hiện là bắt buộc/);
  assert.equal(gemini.calls.length, 0);
});

test("retains external prerequisites in forward conditions scoped to a program", async () => {
  const { service } = createService([]);
  const result = await service.reply({ userId: "catalog-test", message: "Điều kiện của IT4735 trong chương trình Kỹ thuật Máy tính qua 2 tầng" });
  assert.equal(result.toolUsed, "csv_catalog");
  assert.match(result.reply, /điều kiện ngoài chương trình vẫn được giữ/);
  assert.match(result.reply, /IT3283/);
});

test("rejects unsupported multi-level depths and does not guess ambiguous source codes", async () => {
  const { service } = createService([]);
  assert.match((await service.reply({ userId: "catalog-test", message: "Điều kiện IT4735 qua 9 tầng" })).reply, /từ 1 đến 8/);
  assert.match((await service.reply({ userId: "catalog-test", message: "Điều kiện TEX5913 qua 2 tầng" })).reply, /TEX5913\?/);
});

test("routes a concurrent-course reverse question to the condition graph", async () => {
  const { service } = createService([]);
  const result = await service.reply({ userId: "catalog-test", message: "BF2010 là song hành của môn nào?" });
  assert.equal(result.toolUsed, "csv_catalog");
  assert.match(result.reply, /BF2011/);
  assert.match(result.reply, /song hành/);
});

test("answers relation-filtered questions for group markers from the CSV", async () => {
  const { service } = createService([]);
  const forward = await service.reply({ userId: "catalog-test", message: "Điều kiện của BF3501E là gì?" });
  assert.match(forward.reply, /BF3508E \[song hành/);
  assert.match(forward.reply, /BF3509E \[song hành/);
  assert.match(forward.reply, / VÀ /);
  const concurrent = await service.reply({ userId: "catalog-test", message: "BF3508E là song hành của môn nào?" });
  assert.match(concurrent.reply, /Tầng 1: BF3508E → BF3501E/);
  assert.match(concurrent.reply, /BF3508E \[song hành/);
  const prerequisite = await service.reply({ userId: "catalog-test", message: "MI1141 là tiên quyết của môn nào?" });
  assert.match(prerequisite.reply, /Tầng 1: MI1141 → ET2070/);
});

test("uses CSV independently when ToolHub search is unavailable", async () => {
  const messages = new FakeMessageRepository();
  const gemini = new FakeGeminiClient();
  const service = new ChatService({
    messageRepository: messages,
    geminiClient: gemini,
    toolHubClient: {
      async searchCourses(): Promise<CourseSearchResult[]> {
        throw new ToolHubError("TOOLHUB_UNAVAILABLE", "ToolHub hiện không sẵn sàng");
      },
      async getCourseDependencyTree(): Promise<{ courseCode: string; url: string }> {
        throw new Error("not used");
      },
      async getCourseGroupDependencyTree(): Promise<{ courseCodes: string[]; png: Buffer }> {
        throw new Error("not used");
      }
    },
    runtimeSettingsProvider: settingsProvider()
  });

  const result = await service.reply({ userId: "student-1", message: "IT4735 học gì?" });

  assert.equal(result.intent, "course_search");
  assert.equal(result.toolUsed, "csv_catalog");
  assert.equal(gemini.calls.length, 0);
  assert.match(result.reply, /IT4735/);
});
