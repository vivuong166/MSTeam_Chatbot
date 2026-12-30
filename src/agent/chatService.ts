import { intentRouter, type IntentRoute } from "./intentRouter";
import { getCsvCatalogRows, parseCatalogQuestion, replyFromCsv, replyForExactCourseName } from "../services/csvCatalog";
import { moduleQuery, programQuery, replyFromPrograms } from "../services/programReply";
import { replyFromConditionMentions } from "../services/conditionReply";
import { replyForAbsence } from "../services/absenceConditionReply";
import { answerConditionScenario } from "../services/conditionScenario";
import { isForwardConditionGraphQuestion, replyFromForwardConditionGraph } from "../services/conditionForwardReply";
import { interactionRepository } from "../repositories/interactionRepository";
import { searchRelevant, renderDiscovery, renderExcerpts, type Discovery } from "../../rag/search";
import type { AgentAudit, AgentIntent, AgentReply, AgentTool } from "../domain/agent";
import type { ChatRequest } from "../domain/chat";
import type { ChatMessage, ChatRole } from "../domain/chat";
import type { CourseSearchResult } from "../domain/course";
import { messageRepository } from "../repositories/messageRepository";
import {
  geminiClient,
  type GenerationOptions,
  type GenerationResult
} from "../services/geminiClient";
import { ToolHubError, toolHubClient } from "../services/toolhubClient";
import { conditionTreeSvgStore, treeImageStore } from "../services/treeImageStore";
import { queryConditionGraph } from "../services/conditionGraph";
import { findConditionMentions } from "../services/conditionReferences";
import { renderConditionTreesSvg } from "../services/conditionTreeSvg";
import { resolveModuleSelection, resolveProgramScope, resolveProgramSelection, resolveSavedProgramScope, type ProgramScope } from "../services/programScope";
import { normalizeProgramText } from "../services/programCatalog";
import { conversationContextRepository, type ConversationContext, type ConversationContextStore,
  type ProgramSelection } from "../repositories/conversationContextRepository";
import { asksAboutCurrentCourse, asksCoursesBlockedByAbsence, bareCourseSelection, directionChoice, explicitScope, isContextReset, recentTurnsForPlanner, recentTurnsForUnderstanding, scopeChoice, withCourseContext } from "./conversationFollowUp";
import { ConversationTurnQueue } from "./conversationTurnQueue";
import { normalizeSpacedCourseCodes, parseSemanticInterpretation, semanticQuestion } from "./semanticUnderstanding";
import { parseQueryPlan, planRespectsCourseNames } from "./queryPlan";
import { executeQueryPlan } from "./plannedQuery";
import { containsObviousSecret } from "../utils/sensitiveInput";
import { tokenBudget } from "../services/tokenBudget";
import { botControlService, type BotRuntimeSettings } from "../control/botControlService";
import { env } from "../config/env";
import { logger } from "../utils/logger";

type MessageRepository = {
  getRecent(userId: string): Promise<ChatMessage[]>;
  add(userId: string, role: ChatRole, content: string): Promise<void>;
};

type GeminiClient = {
  generate(
    history: ChatMessage[],
    message: string,
    options?: GenerationOptions
  ): Promise<GenerationResult>;
};

type ToolHubClient = {
  searchCourses(query: string): Promise<CourseSearchResult[]>;
  getCourseDependencyTree(courseCode: string): Promise<{ courseCode: string; url: string }>;
  getCourseGroupDependencyTree(courseCodes: string[]): Promise<{ courseCodes: string[]; png: Buffer }>;
};

type TreeImageStore = {
  save(png: Buffer): string;
};

type TokenBudget = {
  canGenerate(conversationId: string, tokenLimit?: number, pendingTokens?: number): Promise<boolean>;
  canGenerateGlobally?(tokenLimit: number, pendingTokens?: number): Promise<boolean>;
};

type RuntimeSettingsProvider = {
  getRuntimeSettings(): Promise<BotRuntimeSettings>;
};

type ChatServiceDependencies = {
  lastCsvCourse?: (conversationId: string) => Promise<string | undefined>;
  discover?: typeof searchRelevant;
  messageRepository?: MessageRepository;
  geminiClient?: GeminiClient;
  toolHubClient?: ToolHubClient;
  treeImageStore?: TreeImageStore;
  tokenBudget?: TokenBudget;
  runtimeSettingsProvider?: RuntimeSettingsProvider;
  contextStore?: ConversationContextStore;
  /** The exported production service enables this; isolated tests can inject it explicitly. */
  useGeminiUnderstanding?: boolean;
  useQueryPlanner?: boolean;
};

type GenerationAttempt = {
  result: GenerationResult | null;
  rateLimit: "per_user" | "global" | null;
};

type UnderstandingTrace = { mode: "gemini" | "rules" | "fallback"; reason?: AgentReply["understandingReason"]; result?: GenerationResult };

function toolAudit(
  status: AgentAudit["status"],
  toolRequest: unknown,
  toolResponseSummary: unknown
): AgentAudit {
  return { status, toolRequest, toolResponseSummary };
}

/** Reject newly invented identifiers, numbers and links in the language layer. */
export function groundedAnswerIsSafe(answer: string, canonical: string): boolean {
  if (!answer.trim() || answer.length > 16000 || /https?:\/\//i.test(answer) && !/https?:\/\//i.test(canonical)) return false;
  const codes = (text: string) => [...text.matchAll(/\b\d*[A-Za-z]{2,10}\d{3,6}[A-Za-z]?\b/g)]
    .map(match => match[0].toUpperCase());
  const allowedCodes = new Set(codes(canonical));
  if (codes(answer).some(code => !allowedCodes.has(code))) return false;
  const statedCodes = new Set(codes(answer));
  if (codes(canonical).some(code => !statedCodes.has(code))) return false;
  if (/chưa có nguồn xác minh|chưa đủ căn cứ|đây là giả định/i.test(canonical) &&
      !/chưa|không có|giả định|nếu|thiếu/i.test(answer)) return false;
  if (/cách gọi trong câu hỏi có thể chỉ/i.test(canonical) && !/có thể|nếu|mình hiểu|có phải/i.test(answer)) return false;
  const numbers = (text: string) => [...text.matchAll(/\b\d+(?:[.,]\d+)?\b/g)]
    .map(match => match[0].replace(",", "."));
  const allowedNumbers = new Set(numbers(canonical));
  return numbers(answer.replace(/^\s*\d+[.)]\s+/gm, "")).every(number => allowedNumbers.has(number));
}

export class ChatService {
  private readonly lastCsvCourse: (conversationId: string) => Promise<string | undefined>;
  private readonly discover: typeof searchRelevant;
  private readonly messages: MessageRepository;
  private readonly gemini: GeminiClient;
  private readonly toolHub: ToolHubClient;
  private readonly trees: TreeImageStore;
  private readonly budget: TokenBudget;
  private readonly runtimeSettings: RuntimeSettingsProvider;
  private readonly contexts: ConversationContextStore;
  private readonly useGeminiUnderstanding: boolean;
  private readonly useQueryPlanner: boolean;
  private readonly turnQueue = new ConversationTurnQueue();

  constructor(dependencies: ChatServiceDependencies = {}) {
    this.lastCsvCourse = dependencies.lastCsvCourse ?? (id => interactionRepository.lastCsvCourse(id));
    this.discover = dependencies.discover || searchRelevant;
    this.messages = dependencies.messageRepository || messageRepository;
    this.gemini = dependencies.geminiClient || geminiClient;
    this.toolHub = dependencies.toolHubClient || toolHubClient;
    this.trees = dependencies.treeImageStore || treeImageStore;
    this.budget = dependencies.tokenBudget || tokenBudget;
    this.runtimeSettings = dependencies.runtimeSettingsProvider || botControlService;
    this.contexts = dependencies.contextStore || conversationContextRepository;
    this.useGeminiUnderstanding = dependencies.useGeminiUnderstanding ?? false;
    this.useQueryPlanner = dependencies.useQueryPlanner ?? false;
  }

  async reply(input: ChatRequest): Promise<AgentReply> {
    if (!input.conversationId) return this.replyCore(input, input.message);
    const trace: UnderstandingTrace | undefined = this.useGeminiUnderstanding || this.useQueryPlanner ? { mode: "rules" } : undefined;
    return this.turnQueue.run(input.conversationId, async () => {
      const response = await this.replyWithContext(input, input.conversationId!, trace);
      if (!trace) return response;
      const usage = trace.result?.usage;
      return { ...response, understandingMode: trace.mode, ...(trace.reason ? { understandingReason: trace.reason } : {}),
        ...(usage ? { audit: { ...(response.audit ?? { status: "success" as const }),
          promptTokens: (response.audit?.promptTokens || 0) + usage.promptTokens,
          completionTokens: (response.audit?.completionTokens || 0) + usage.completionTokens,
          totalTokens: (response.audit?.totalTokens || 0) + usage.totalTokens,
          ...(response.audit?.modelName || !trace.result?.modelName ? {} : { modelName: trace.result.modelName }) } } : {}) };
    });
  }

  private async contextResponse(conversationId: string, original: string, state: ConversationContext, reply: string,
    status: "success" | "tool_error" = "success"): Promise<AgentReply> {
    await this.persistConversation(conversationId, original, reply);
    await this.contexts.save(conversationId, state);
    return { intent: "course_search", toolUsed: "none", reply, audit: { status } };
  }

  private async askConditionDirection(conversationId: string, original: string, state: ConversationContext, code: string): Promise<AgentReply> {
    state.pending = { kind: "direction", code };
    return this.contextResponse(conversationId, original, state,
      `Bạn muốn xem điều kiện để học ${code}, các học phần có ${code} trong điều kiện, hay cả hai?`);
  }

  private async replyBothDirections(conversationId: string, original: string, state: ConversationContext,
    code: string, scope: Exclude<ProgramScope, { kind: "clarify" }>): Promise<AgentReply> {
    const [forward, reverse] = await Promise.all([
      replyFromCsv(`Điều kiện ${code}`),
      replyFromConditionMentions(`${code} là điều kiện của môn nào?`, [code], scope)
    ]);
    const summary = reverse.audit?.toolResponseSummary as { visibleTargets?: unknown } | undefined;
    const rows = await getCsvCatalogRows().catch(() => []);
    const exists = rows.filter(row => row["Mã học phần"].toUpperCase() === code).length === 1 &&
      !rows.some(row => row["Mã học phần"].toUpperCase() === `${code}?`);
    state.courses = exists ? [code] : [];
    const visible = Array.isArray(summary?.visibleTargets) ? summary.visibleTargets.filter((value): value is string =>
      typeof value === "string" && /^\d*[A-Z]{2,10}\d{3,6}[A-Z]?$/.test(value)) : [];
    state.conditionTargets = [...new Set([...(exists ? [code] : []), ...visible])].slice(0, 10);
    delete state.pending;
    const reply = `Điều kiện để học ${code}:\n${forward.reply}\n\nCác học phần có ${code} trong điều kiện:\n${reverse.reply}`;
    await this.persistConversation(conversationId, original, reply);
    await this.contexts.save(conversationId, state);
    return { intent: "course_search", toolUsed: "csv_catalog", reply, audit: {
      status: forward.audit?.status === "tool_error" || reverse.audit?.status === "tool_error" ? "tool_error" : "success",
      toolRequest: { code, directions: ["forward", "reverse"], scope: scope.label },
      toolResponseSummary: { forward: forward.audit?.toolResponseSummary, reverse: reverse.audit?.toolResponseSummary }
    } };
  }

  private async replyAbsence(conversationId: string, original: string, state: ConversationContext,
    code: string, scope: Exclude<ProgramScope, { kind: "clarify" }>): Promise<AgentReply> {
    const result = await replyForAbsence(code, scope);
    if (result.audit?.status !== "tool_error") {
      const rows = await getCsvCatalogRows().catch(() => []);
      state.courses = rows.filter(row => row["Mã học phần"].trim().toUpperCase() === code).length === 1 &&
        !rows.some(row => row["Mã học phần"].trim().toUpperCase() === `${code}?`) ? [code] : [];
      delete state.conditionTargets;
      delete state.pending;
    }
    await this.persistConversation(conversationId, original, result.reply);
    await this.contexts.save(conversationId, state);
    return result;
  }

  private async replyWithPlan(input: ChatRequest, conversationId: string, state: ConversationContext,
    trace?: UnderstandingTrace): Promise<AgentReply> {
    const question = input.message;
    if (state.courses.length) state.courseHistory = [...new Set([...(state.courseHistory || []), ...state.courses])].slice(-8);
    if (question.length > 1000) return {
      reply: "Bạn gửi câu hỏi ngắn hơn một chút nhé; mình chưa thể phân tích chắc chắn yêu cầu quá dài.",
      intent: "general", toolUsed: "none", audit: { status: "success" }
    };
    if (containsObviousSecret(question)) return {
      reply: "Mình không xử lý mật khẩu, mã xác thực hoặc khóa truy cập. Bạn hãy gửi lại câu hỏi học phần mà không kèm thông tin đó nhé.",
      intent: "general", toolUsed: "none", audit: { status: "success" }
    };
    let modelQuestion = question;
    let catalogRows: Awaited<ReturnType<typeof getCsvCatalogRows>> | undefined;
    try { catalogRows = await getCsvCatalogRows();
      modelQuestion = normalizeSpacedCourseCodes(question, catalogRows.map(row => row["Mã học phần"])); }
    catch { /* The query layer will report a source failure if a catalog lookup is needed. */ }
    const recent = recentTurnsForPlanner(await this.messages.getRecent(conversationId));
    const settings = await this.runtimeSettings.getRuntimeSettings();
    const attempt = await this.generateWithBudget(conversationId, [], JSON.stringify({ question: modelQuestion,
      context: { currentCourses: state.courses, courseHistory: state.courseHistory || [],
        recommendations: state.recommendations || [], pending: state.pending || null,
        selectedProgram: state.program || null, grade: state.grade || null, grades: state.grades || {},
        gradeTargets: state.gradeTargets || [], conditionTargets: state.conditionTargets || [] }, recentTurns: recent }), settings, "planning");
    if (attempt.result) trace!.result = attempt.result;
    if (!attempt.result?.ok) {
      if (trace) { trace.mode = "fallback"; trace.reason = attempt.rateLimit ? "quota"
        : attempt.result?.code === "MODEL_RATE_LIMITED" ? "gemini_rate_limit"
          : attempt.result?.code === "MODEL_TIMEOUT" ? "timeout" : "unavailable"; }
      const providerRateLimited = attempt.result?.code === "MODEL_RATE_LIMITED";
      return { reply: attempt.rateLimit ? "Đã đạt giới hạn sử dụng Gemini hôm nay. Bạn thử lại sau nhé."
        : providerRateLimited
          ? "Gemini đang từ chối yêu cầu vì đã chạm hạn mức gọi API (429). Bạn thử lại khi hạn mức được làm mới, hoặc dùng lệnh /csv kèm mã môn để tra trực tiếp."
          : attempt.result?.code === "MODEL_TIMEOUT"
            ? "Gemini phản hồi quá lâu nên lượt xử lý này đã hết thời gian chờ. Bạn thử lại hoặc dùng /csv kèm mã môn để tra trực tiếp."
            : attempt.result?.code === "OUTPUT_TRUNCATED" || attempt.result?.code === "SERVICE_NOT_CONFIGURED"
              ? attempt.result.reply
              : attempt.result?.reply.startsWith("Gemini trả lỗi HTTP") ? attempt.result.reply
                : "Mình chưa thể phân tích chắc chắn câu hỏi vì Gemini hiện không khả dụng. Bạn thử lại sau, hoặc dùng lệnh /csv kèm mã môn để tra trực tiếp.",
        intent: "general", toolUsed: "none", audit: { status: attempt.rateLimit || providerRateLimited ? "rate_limited" : "model_error" } };
    }
    const plan = parseQueryPlan(attempt.result.reply, modelQuestion, state, recent);
    if (!plan || catalogRows && !planRespectsCourseNames(plan, modelQuestion, catalogRows)) {
      if (trace) { trace.mode = "fallback"; trace.reason = "invalid"; }
      return { reply: "Mình chưa phân tích chắc chắn câu hỏi này. Bạn nêu rõ môn và thông tin cần tra giúp mình nhé.",
        intent: "general", toolUsed: "none", audit: { status: "model_error" } };
    }
    if (trace) { trace.mode = "gemini"; delete trace.reason; }
    if (plan.intent === "tree") {
      const codes = plan.courseCodes.length ? plan.courseCodes : state.courses;
      const treeQuestion = `Vẽ cây điều kiện ${codes.join(" ")}`;
      const treeRoute = intentRouter.route(treeQuestion);
      const response = await this.replyToDependencyTree(treeRoute, question);
      if (codes.length) state.courses = codes.slice(0, 8);
      await this.persistConversation(conversationId, question, response.reply);
      await this.contexts.save(conversationId, state);
      return response;
    }
    let result: Awaited<ReturnType<typeof executeQueryPlan>>;
    try { result = await executeQueryPlan(plan, modelQuestion, state); }
    catch {
      return { reply: "Mình chưa đọc được dữ liệu học phần để trả lời chính xác. Bạn thử lại sau nhé.",
        intent: "course_search", toolUsed: "none", audit: { status: "tool_error" } };
    }
    let answer = result.canonicalAnswer;
    let renderMode = "deterministic";
    let composer: GenerationResult | undefined;
    if (result.compose && answer.length <= 15000) {
      const composed = await this.generateWithBudget(conversationId, [], JSON.stringify({ question,
        canonicalAnswer: answer, evidence: result.evidence, style: plan.style, language: plan.language }), settings, "grounded_answer",
      attempt.result.usage?.totalTokens || 0);
      composer = composed.result || undefined;
      if (composer?.ok && groundedAnswerIsSafe(composer.reply, answer)) {
        answer = composer.reply;
        if (plan.style !== "brief" && result.canonicalAnswer.includes("Nguồn:") &&
            !/Nguồn:|Source:/i.test(answer))
          answer = `${answer.trim()}\n${plan.language === "en" ? "Source: course CSV dated 26/10/2026." : "Nguồn: CSV học phần ngày 26/10/2026."}`;
        renderMode = "gemini";
      }
    }
    if (result.pendingDirection) {
      state.courses = [result.pendingDirection];
      state.pending = { kind: "direction", code: result.pendingDirection };
    } else if (result.pendingScope) {
      state.courses = [result.pendingScope.code];
      state.pending = { kind: "scope", question: result.pendingScope.question,
        codes: [result.pendingScope.code], includeForward: plan.intent === "both" };
    } else if (result.clarificationCandidates) {
      state.pending = { kind: "course", question, candidates: result.clarificationCandidates.slice(0, 8) };
    } else if (result.selectedCourses?.length) {
      state.courses = result.selectedCourses.slice(0, 8);
      state.courseHistory = [...new Set([...(state.courseHistory || []), ...state.courses])].slice(-8);
      delete state.pending;
      if (plan.intent === "grading" && state.courses.length === 1 &&
          [plan.processScore, plan.finalScore, plan.targetScore].every(value => value === null || value >= 0 && value <= 10)) {
        const course = state.courses[0];
        const previous = state.grades?.[course] || (state.grade?.course === course ? state.grade : { course });
        state.grade = { ...previous,
          ...(plan.processScore !== null ? { processScore: plan.processScore } : {}),
          ...(plan.finalScore !== null ? { finalScore: plan.finalScore } : {}),
          ...(plan.targetScore !== null ? { targetScore: plan.targetScore } : {}) };
        state.grades = { ...(state.grades || {}), [course]: state.grade };
        if (Object.keys(state.grades).length > 8) {
          const oldest = Object.keys(state.grades)[0];
          delete state.grades[oldest];
        }
      }
    }
    if (plan.intent === "grading") {
      const requested = [...plan.targetGrades, ...(plan.targetGrade ? [plan.targetGrade] : [])];
      if (requested.length) state.gradeTargets = [...new Set([...(state.gradeTargets || []), ...requested])].slice(-4);
    }
    if (result.toolUsed === "course_discovery") {
      const codes = [...answer.matchAll(/\b\d*[A-Za-z]{2,10}\d{3,6}[A-Za-z]?\b/g)]
        .map(match => match[0].toUpperCase());
      state.recommendations = [...new Set(codes)].slice(0, 8);
    }
    await this.persistConversation(conversationId, question, answer);
    await this.contexts.save(conversationId, state);
    return { reply: answer, intent: result.intent, toolUsed: result.toolUsed,
      answerMode: renderMode === "gemini" ? "gemini" : "verified_fallback",
      audit: { status: "success", modelName: composer?.modelName || attempt.result.modelName,
        promptTokens: composer?.usage?.promptTokens || 0, completionTokens: composer?.usage?.completionTokens || 0,
        totalTokens: composer?.usage?.totalTokens || 0,
        toolRequest: { plan }, toolResponseSummary: { evidence: result.evidence, renderMode } } };
  }

  private async replyWithContext(input: ChatRequest, conversationId: string, trace?: UnderstandingTrace): Promise<AgentReply> {
    const original = input.message;
    const initial = intentRouter.route(original);
    const normalized = normalizeProgramText(original);
    const stored = await this.contexts.get(conversationId);
    const previousCode = stored ? undefined : await this.lastCsvCourse(conversationId);
    const state: ConversationContext = stored ?? { courses: previousCode && /^\d*[A-Z]{2,10}\d{3,6}[A-Z]?$/.test(previousCode) ? [previousCode] : [] };
    const preserve = initial.excludedRequest || ["outside", "greeting", "availability", "eligibility"].includes(initial.kind);
    if (isContextReset(original)) {
      return this.contextResponse(conversationId, original, { courses: [] }, "Đã xóa ngữ cảnh môn và chương trình đang dùng. Lịch sử đã lưu không bị xóa.");
    }
    if (/^(?:xoa|bo|quen) (?:chuong trinh|bo loc chuong trinh)(?: da chon)?$/.test(normalized)) {
      delete state.program; delete state.pending; delete state.conditionTargets;
      return this.contextResponse(conversationId, original, state, "Đã bỏ chương trình và module đang chọn; ngữ cảnh môn được giữ lại.");
    }
    if (/^(?:xoa|bo|quen) (?:module|mo dun|bo loc module)(?: da chon)?$/.test(normalized)) {
      if (state.program) delete state.program.moduleName;
      delete state.pending; delete state.conditionTargets;
      return this.contextResponse(conversationId, original, state, "Đã bỏ module đang chọn; chương trình và ngữ cảnh môn được giữ lại.");
    }

    if (this.useQueryPlanner && !/^(?:\/csv(?=\s|$)|csv:|\/rag(?=\s|$)|tim mon:)/i.test(original.trim()) &&
        !(!state.pending && /^\d*[A-Za-z]{2,10}\d{3,6}[A-Za-z]?$/.test(original.trim())) &&
        !/^(?:chon|doi|dung|luu) (?:chuong trinh|module|mo dun|khoi kien thuc)\b/.test(normalized) &&
        !(state.pending?.kind === "scope" && scopeChoice(original)) &&
        !(state.pending?.kind === "direction" && directionChoice(original, state.pending.code)) &&
        initial.kind !== "greeting") {
      return this.replyWithPlan(input, conversationId, state, trace);
    }

    let effective = initial.safeText || original;
    let scopeQuestion = effective;
    let scopeOverride: ProgramScope | undefined;
    let skipScopeQuestion = false;
    const pending = state.pending;
    const selection = bareCourseSelection(original);

    if (!preserve && pending?.kind === "direction") {
      const direction = directionChoice(original, pending.code);
      if (direction === "both") {
        if (state.program) {
          const saved = await resolveSavedProgramScope(state.program);
          if (saved.kind !== "selected") return this.contextResponse(conversationId, original, state,
            saved.kind === "clarify" ? saved.reply : "Bạn chọn lại chương trình nhé.");
          state.pending = { kind: "scope", question: `${pending.code} là điều kiện của môn nào?`, codes: [pending.code], includeForward: true };
          return this.contextResponse(conversationId, original, state,
            `Mình sẽ xem cả hai hướng. Với các môn có ${pending.code} trong điều kiện, bạn muốn xem theo phạm vi nào?\n1. ${saved.label}\n2. Toàn bộ snapshot CSV\nBạn trả lời 1 hoặc 2 nhé.`);
        }
        return this.replyBothDirections(conversationId, original, state, pending.code,
          { kind: "all", label: "toàn bộ snapshot CSV" });
      }
      if (direction === "forward" || direction === "reverse") {
        effective = direction === "forward" ? `Điều kiện ${pending.code}` : `${pending.code} là điều kiện của môn nào?`;
        scopeQuestion = effective;
        delete state.pending;
      } else if (!initial.courseCodes.length && initial.kind === "clarify") {
        return this.contextResponse(conversationId, original, state, `Bạn chọn điều kiện để học ${pending.code}, các môn có ${pending.code} trong điều kiện, hoặc trả lời “cả hai” nhé.`);
      } else delete state.pending;
    } else if (!preserve && pending?.kind === "scenario") {
      const index = /^\d+$/.test(normalized) ? Number(normalized) - 1 : -1;
      const chosen = selection || (index >= 0 ? pending.candidates[index] : undefined);
      if (chosen && pending.candidates.includes(chosen)) {
        try {
          const answer = answerConditionScenario([chosen], pending.studied, await getCsvCatalogRows());
          delete state.pending;
          return this.contextResponse(conversationId, original, state, answer.reply);
        } catch {
          return this.contextResponse(conversationId, original, state, "Mình chưa đọc được dữ liệu điều kiện. Bạn vui lòng thử lại sau.", "tool_error");
        }
      }
      if (!initial.courseCodes.length && initial.kind === "clarify") return this.contextResponse(conversationId, original, state,
        `Bạn chọn số hoặc mã một trong các môn sau nhé: ${pending.candidates.join(", ")}.`);
      delete state.pending;
    } else if (!preserve && pending?.kind === "scope") {
      const choice = scopeChoice(original);
      if (choice) {
        if (choice === "selected") {
          if (!state.program) {
            state.pending = { kind: "program", resume: { question: pending.question, codes: pending.codes } };
            return this.contextResponse(conversationId, original, state, "Bạn chọn chương trình và phiên bản trước nhé.");
          }
          scopeOverride = await resolveSavedProgramScope(state.program);
          if (scopeOverride.kind === "clarify") return this.contextResponse(conversationId, original, state, scopeOverride.reply);
        } else scopeOverride = { kind: "all", label: "toàn bộ snapshot CSV" };
        if (pending.includeForward) return this.replyBothDirections(conversationId, original, state, pending.codes[0], scopeOverride);
        if (pending.absence) return this.replyAbsence(conversationId, original, state, pending.codes[0], scopeOverride);
        effective = pending.question; scopeQuestion = pending.question; skipScopeQuestion = true;
        delete state.pending;
      } else if (!initial.courseCodes.length && initial.kind === "clarify") {
        return this.contextResponse(conversationId, original, state, "Bạn chọn 1 để lọc theo chương trình/module đã chọn, hoặc 2 để tra toàn bộ CSV nhé.");
      } else delete state.pending;
    } else if (!preserve && pending?.kind === "course" && selection) {
      if (pending.candidates.length && !pending.candidates.includes(selection)) {
        return this.contextResponse(conversationId, original, state, `Bạn chọn một trong các mã đã nêu: ${pending.candidates.join(", ")}. Nếu muốn tra môn khác, hãy gửi câu hỏi mới kèm mã môn.`);
      }
      effective = withCourseContext(pending.question, selection);
      scopeQuestion = pending.question;
      delete state.pending;
    } else if (!preserve && pending?.kind === "program" && !initial.courseCodes.length &&
        !/\b(?:chuong trinh|module|mo dun)\b/.test(normalized) && initial.kind === "clarify") {
      const resolved = await resolveProgramSelection(`Chọn chương trình ${original}`);
      if (resolved.kind !== "selected") return this.contextResponse(conversationId, original, state,
        resolved.kind === "clarify" ? resolved.reply : "Bạn cho mình tên chương trình cụ thể nhé.");
      state.program = resolved.selection;
      delete state.pending; delete state.conditionTargets;
      if (pending.resume) {
        if (/\b(?:module|mo dun|khoi kien thuc)\b/.test(normalizeProgramText(pending.resume.question)) && !state.program.moduleName) {
          state.pending = { kind: "module", resume: pending.resume };
          const choices = await resolveModuleSelection(state.program, "");
          return this.contextResponse(conversationId, original, state, `Đã chọn ${resolved.label}.\n${choices.kind === "clarify" ? choices.reply : "Bạn chọn module cụ thể nhé."}`);
        }
        effective = pending.resume.question; scopeQuestion = pending.resume.question;
        scopeOverride = resolved; skipScopeQuestion = true;
      } else return this.contextResponse(conversationId, original, state,
        `Đã chọn ${resolved.label}. Đây là bộ lọc bạn chọn, chưa xác minh chương trình học của bạn.`);
    } else if (!preserve && pending?.kind === "module" && state.program && !initial.courseCodes.length &&
        !/\b(?:chuong trinh|module|mo dun)\b/.test(normalized) && initial.kind === "clarify") {
      const resolved = await resolveModuleSelection(state.program, original);
      if (resolved.kind !== "selected") return this.contextResponse(conversationId, original, state,
        resolved.kind === "clarify" ? resolved.reply : "Bạn cho mình tên module cụ thể nhé.");
      state.program = resolved.selection; delete state.pending; delete state.conditionTargets;
      if (pending.resume) {
        effective = pending.resume.question; scopeQuestion = pending.resume.question;
        scopeOverride = resolved; skipScopeQuestion = true;
      } else return this.contextResponse(conversationId, original, state, `Đã chọn ${resolved.label}. Đây là bộ lọc tra cứu, chưa xác minh hồ sơ của bạn.`);
    } else if (!preserve && pending && (initial.courseCodes.length || initial.kind !== "clarify")) {
      delete state.pending;
    }

    if (!preserve && /^(?:chon|doi|dung|luu) chuong trinh\b/.test(normalized)) {
      const resolved = await resolveProgramSelection(original);
      if (resolved.kind !== "selected") {
        state.pending = { kind: "program" };
        return this.contextResponse(conversationId, original, state, resolved.kind === "clarify" ? resolved.reply : "Bạn cho mình tên chương trình nhé.");
      }
      const clearedModule = Boolean(state.program?.moduleName && !resolved.selection.moduleName);
      state.program = resolved.selection; delete state.pending; delete state.conditionTargets;
      return this.contextResponse(conversationId, original, state,
        `Đã chọn ${resolved.label}.${clearedModule ? " Đã bỏ module cũ." : ""}` +
        (state.courses.length ? ` Môn đang hỏi (${state.courses.join(", ")}) vẫn được giữ.` : "") +
        " Đây là bộ lọc bạn chọn, chưa xác minh chương trình học của bạn.");
    }
    if (!preserve && /^(?:chon|doi|dung|luu) (?:module|mo dun|khoi kien thuc)\b/.test(normalized)) {
      if (!state.program) {
        state.pending = { kind: "program" };
        return this.contextResponse(conversationId, original, state, "Bạn chọn chương trình và phiên bản trước, rồi chọn module nhé.");
      }
      const resolved = await resolveModuleSelection(state.program, moduleQuery(original) || "");
      if (resolved.kind !== "selected") {
        state.pending = { kind: "module" };
        return this.contextResponse(conversationId, original, state, resolved.kind === "clarify" ? resolved.reply : "Bạn cho mình tên module nhé.");
      }
      state.program = resolved.selection; delete state.pending; delete state.conditionTargets;
      return this.contextResponse(conversationId, original, state, `Đã chọn ${resolved.label}. Đây là bộ lọc tra cứu, chưa xác minh hồ sơ của bạn.`);
    }

    if (!preserve && !state.pending && asksCoursesBlockedByAbsence(original, initial.courseCodes)) {
      const code = initial.courseCodes[0];
      const explicit = explicitScope(original);
      if (!explicit && state.program) {
        const saved = await resolveSavedProgramScope(state.program);
        if (saved.kind !== "selected") return this.contextResponse(conversationId, original, state,
          saved.kind === "clarify" ? saved.reply : "Bạn chọn lại chương trình nhé.");
        state.pending = { kind: "scope", question: original, codes: [code], absence: true };
        return this.contextResponse(conversationId, original, state,
          `Bạn muốn xem các môn theo phạm vi nào?\n1. ${saved.label}\n2. Toàn bộ snapshot CSV\nBạn trả lời 1 hoặc 2 nhé.`);
      }
      let scope: ProgramScope;
      if (explicit === "relative" && state.program && !state.program.moduleName && /\b(?:module|mo dun|khoi kien thuc)\b/.test(normalized))
        return this.contextResponse(conversationId, original, state, "Bạn chưa chọn module. Hãy chọn module trước hoặc nêu rõ phạm vi khác nhé.");
      if (explicit === "relative") scope = state.program ? await resolveSavedProgramScope(state.program)
        : { kind: "clarify", reply: "Bạn chưa chọn chương trình. Hãy chọn chương trình trước hoặc hỏi phạm vi toàn bộ CSV nhé." };
      else if (explicit === "named") scope = await resolveProgramScope(original);
      else scope = { kind: "all", label: "toàn bộ snapshot CSV" };
      if (scope.kind === "clarify") return this.contextResponse(conversationId, original, state, scope.reply);
      return this.replyAbsence(conversationId, original, state, code, scope);
    }

    if (!preserve && !state.pending && state.conditionTargets?.length && initial.courseCodes.length &&
        /\b(?:neu|gia su)\b/.test(normalized) && /\bhoc\b/.test(normalized) &&
        /\b(?:da hoc|roi|xong)\b/.test(normalized) && !/\b(?:chua|khong|dat|truot|dang hoc)\b/.test(normalized)) {
      try {
        if (initial.courseCodes.length > 8) return this.contextResponse(conversationId, original, state, "Bạn cho mình tối đa 8 mã môn trong một giả định nhé.");
        const answer = answerConditionScenario(state.conditionTargets, initial.courseCodes, await getCsvCatalogRows());
        if (answer.candidates) state.pending = { kind: "scenario", candidates: answer.candidates, studied: initial.courseCodes };
        return this.contextResponse(conversationId, original, state, answer.reply);
      } catch {
        return this.contextResponse(conversationId, original, state, "Mình chưa đọc được dữ liệu điều kiện. Bạn vui lòng thử lại sau.", "tool_error");
      }
    }

    // A generic relationship request does not say which direction to traverse.
    if (!preserve && !state.pending && initial.kind === "course" && initial.courseCodes.length === 1 &&
        /\blien quan\b/.test(normalized) && /\b(?:mon nao|hoc phan nao)\b/.test(normalized) &&
        !parseCatalogQuestion(original).fields.length) {
      return this.askConditionDirection(conversationId, original, state, initial.courseCodes[0]);
    }

    // Commands, pending answers and clearly excluded requests use the deterministic path.
    // Do not send apparent credentials or long messages to the external model.
    const sensitive = /\b(?:mat khau|password|passcode|ma otp|otp|api key|access token|ma xac thuc)\b/.test(normalized);
    const command = /^(?:\/csv(?=\s|$)|csv:|\/rag(?=\s|$)|tìm môn:|tim mon:)/i.test(original.trim());
    if (this.useGeminiUnderstanding && trace && !preserve && !skipScopeQuestion && !scopeOverride && effective === (initial.safeText || original) &&
        !command && !bareCourseSelection(original) && !sensitive && original.length <= 1000) {
      trace.mode = "fallback";
      trace.reason = "unavailable";
      try {
        const modelQuestion = /\b\d*[a-z]{2,10}\s+\d{3,6}[a-z]?\b/i.test(original)
          ? normalizeSpacedCourseCodes(original, (await getCsvCatalogRows()).map(row => row["Mã học phần"])) : original;
        const settings = await this.runtimeSettings.getRuntimeSettings();
        const recentTurns = recentTurnsForUnderstanding(await this.messages.getRecent(conversationId));
        const attempt = await this.generateWithBudget(conversationId, [], JSON.stringify({ question: modelQuestion,
          currentCourses: state.courses, hasSavedProgram: Boolean(state.program), recentTurns }), settings, "understanding");
        if (attempt.result) trace.result = attempt.result;
        if (attempt.rateLimit) trace.reason = "quota";
        if (attempt.result && !attempt.result.ok) trace.reason = attempt.result.code === "MODEL_RATE_LIMITED" ? "gemini_rate_limit"
          : attempt.result.code === "MODEL_TIMEOUT" ? "timeout" : attempt.result.code === "OUTPUT_TRUNCATED" ? "truncated" : "unavailable";
        if (attempt.result?.ok) {
          trace.reason = "invalid";
          const plan = parseSemanticInterpretation(attempt.result.reply, modelQuestion);
          const understood = plan && semanticQuestion(plan, modelQuestion);
          if (understood) {
            trace.mode = "gemini";
            delete trace.reason;
            if ("clarification" in understood) {
              if (understood.clarification === "question" && initial.kind === "course" && initial.courseCodes.length === 1 &&
                  /\b(?:mon nao|hoc phan nao)\b/.test(normalized) && !parseCatalogQuestion(original).fields.length)
                return this.askConditionDirection(conversationId, original, state, initial.courseCodes[0]);
              return this.contextResponse(conversationId, original, state,
                understood.clarification === "scope" ? "Bạn cho mình tên chương trình hoặc module cụ thể để tra nhé."
                  : understood.clarification === "discovery_scope" ? "Mình chưa thể tìm môn theo nội dung trong riêng chương trình/module này. Bạn có thể hỏi một môn cụ thể hoặc tìm trên toàn bộ nguồn đã nhập."
                    : "Mình chưa rõ bạn muốn tra môn, điều kiện hay thông tin nào. Bạn nói rõ hơn một chút nhé.");
            }
            if ("outside" in understood) return this.contextResponse(conversationId, original, state,
              "Mình hỗ trợ tra cứu học phần HUST và điều kiện học phần. Bạn có thể hỏi về một môn cụ thể nhé.");
            effective = understood.question;
            scopeQuestion = understood.scopeQuestion;
          }
        }
      } catch {
        // Keep the existing deterministic path when model, budget or settings are unavailable.
      }
    }

    let route = intentRouter.route(effective);
    if (trace?.mode === "fallback" && route.kind === "course" && route.courseCodes.length === 1 &&
        /\b(?:mon nao|hoc phan nao)\b/.test(normalized) && !parseCatalogQuestion(original).fields.length) {
      return this.askConditionDirection(conversationId, original, state, route.courseCodes[0]);
    }
    if (!preserve && asksAboutCurrentCourse(effective, route)) {
      if (state.courses.length !== 1) {
        if (effective.length > 1000) return this.contextResponse(conversationId, original, state, "Bạn cho mình mã môn và câu hỏi ngắn hơn nhé.");
        state.pending = { kind: "course", question: effective, candidates: [...state.courses] };
        const question = state.courses.length
          ? `Bạn muốn hỏi về môn nào: ${state.courses.join(", ")}? Bạn trả lời bằng mã môn nhé.`
          : "Bạn muốn hỏi về học phần nào? Cho mình mã hoặc tên môn nhé.";
        return this.contextResponse(conversationId, original, state, question);
      }
      effective = withCourseContext(effective, state.courses[0]);
      route = intentRouter.route(effective);
    }

    const scopeIntent = explicitScope(scopeQuestion);
    if (!preserve && !scopeOverride && scopeIntent === "all") scopeOverride = { kind: "all", label: "toàn bộ snapshot CSV" };
    if (!preserve && !scopeOverride && scopeIntent === "relative" && state.program && !state.program.moduleName &&
        /\b(?:module|mo dun|khoi kien thuc)\b/.test(normalizeProgramText(scopeQuestion))) {
      if (effective.length > 1000 || route.courseCodes.length > 8) return this.contextResponse(conversationId, original, state, "Bạn cho mình câu hỏi ngắn hơn để chọn module nhé.");
      state.pending = { kind: "module", resume: { question: effective, codes: route.courseCodes } };
      const choices = await resolveModuleSelection(state.program, "");
      return this.contextResponse(conversationId, original, state, choices.kind === "clarify" ? choices.reply : "Bạn chọn module cụ thể nhé.");
    }
    if (!preserve && !scopeOverride && scopeIntent === "relative" && state.program) {
      scopeOverride = await resolveSavedProgramScope(state.program);
      if (scopeOverride.kind === "clarify") return this.contextResponse(conversationId, original, state, scopeOverride.reply);
    }
    if (!preserve && !scopeOverride && scopeIntent === "named" && state.program &&
        !programQuery(scopeQuestion) && moduleQuery(scopeQuestion)) {
      scopeOverride = await resolveModuleSelection(state.program, moduleQuery(scopeQuestion)!);
      if (scopeOverride.kind === "clarify") return this.contextResponse(conversationId, original, state, scopeOverride.reply);
    }
    if (!preserve && !scopeOverride && scopeIntent === "relative" && !state.program &&
        (route.kind === "reverse" || route.kind === "program" || route.intent === "course_dependency_tree" ||
         route.intent === "course_group_tree" || isForwardConditionGraphQuestion(effective))) {
      if (effective.length > 1000) return this.contextResponse(conversationId, original, state, "Bạn cho mình câu hỏi ngắn hơn để chọn chương trình nhé.");
      state.pending = { kind: "program", resume: { question: effective, codes: route.courseCodes } };
      const choices = await resolveProgramScope(scopeQuestion);
      return this.contextResponse(conversationId, original, state, choices.kind === "clarify" ? choices.reply : "Bạn chọn chương trình và phiên bản trước nhé.");
    }
    if (!preserve && !skipScopeQuestion && route.kind === "reverse" && route.courseCodes.length === 1 && state.program && !scopeIntent) {
      if (effective.length > 1000) return this.contextResponse(conversationId, original, state, "Bạn cho mình câu hỏi ngắn hơn để chọn phạm vi nhé.");
      const saved = await resolveSavedProgramScope(state.program);
      if (saved.kind !== "selected") return this.contextResponse(conversationId, original, state,
        saved.kind === "clarify" ? saved.reply : "Bạn chọn lại chương trình nhé.");
      let rows: Awaited<ReturnType<typeof getCsvCatalogRows>>;
      try { rows = await getCsvCatalogRows(); }
      catch { return this.contextResponse(conversationId, original, state, "Mình chưa đọc được dữ liệu học phần. Bạn vui lòng thử lại sau.", "tool_error"); }
      const code = route.courseCodes[0];
      state.courses = rows.filter(row => row["Mã học phần"].toUpperCase() === code).length === 1 &&
        !rows.some(row => row["Mã học phần"].toUpperCase() === `${code}?`) ? [code] : [];
      state.pending = { kind: "scope", question: effective, codes: route.courseCodes };
      return this.contextResponse(conversationId, original, state,
        `Bạn muốn xem các môn theo chương trình đã chọn hay toàn bộ CSV?\n1. ${saved.label}\n2. Toàn bộ snapshot CSV\nBạn trả lời 1 hoặc 2, hoặc nói “theo chương trình” hay “toàn bộ” nhé.`);
    }

    if (!preserve && !scopeOverride && !scopeIntent && !state.program && route.kind === "reverse") {
      scopeOverride = { kind: "all", label: "toàn bộ snapshot CSV (chưa chọn chương trình cho hội thoại này)" };
    }

    const scopeWords = normalizeProgramText(scopeQuestion);
    const savedProgramForModule = scopeIntent === "named" && !programQuery(scopeQuestion) &&
      /\b(?:module|mo dun|khoi kien thuc)\b/.test(scopeWords) && !/\bchuong trinh\b/.test(scopeWords);
    const temporaryProgramMention = !preserve && !skipScopeQuestion &&
      scopeIntent === "named" && Boolean(programQuery(scopeQuestion) || moduleQuery(scopeQuestion));
    const response = await this.replyCore({ ...input, message: effective }, original, scopeOverride,
      !scopeIntent || scopeIntent === "relative" || savedProgramForModule ? state.program : undefined,
      temporaryProgramMention, trace?.result?.usage?.totalTokens || 0);
    if (!preserve) {
      const summary = response.audit?.toolResponseSummary as { courseCode?: unknown; total?: unknown; candidates?: unknown; visibleTargets?: unknown } | undefined;
      const toolRequest = response.audit?.toolRequest as { fields?: unknown } | undefined;
      if (response.toolUsed === "csv_catalog" && route.courseCodes.length === 0 && typeof summary?.courseCode === "string") {
        state.courses = [summary.courseCode.toUpperCase()]; delete state.pending;
      } else if (response.toolUsed === "csv_catalog" && route.courseCodes.length === 0 &&
          typeof summary?.total === "number" && summary.total > 1 && Array.isArray(summary.candidates)) {
        const candidates = [...new Set(summary.candidates.filter((code): code is string => typeof code === "string" && /^\d*[A-Z]{2,10}\d{3,6}[A-Z]?$/.test(code)))].slice(0, 8);
        state.courses = [];
        if (candidates.length && effective.length <= 1000) state.pending = { kind: "course", question: effective, candidates };
      } else if (route.courseCodes.length && ["course", "comparison", "reverse", "program", "follow_up"].includes(route.kind)) {
        const requested = route.courseCodes.slice(0, 9);
        try {
          const rows = await getCsvCatalogRows();
          const valid = requested.length <= 8 && requested.every(code =>
            rows.filter(row => row["Mã học phần"].toUpperCase() === code).length === 1 &&
            !rows.some(row => row["Mã học phần"].toUpperCase() === `${code}?`));
          state.courses = valid ? requested : [];
        } catch { state.courses = []; }
      }
      if (route.kind === "reverse" && response.audit?.status === "success" && Array.isArray(summary?.visibleTargets)) {
        state.conditionTargets = summary.visibleTargets.filter((code): code is string => typeof code === "string" && /^\d*[A-Z]{2,10}\d{3,6}[A-Z]?$/.test(code)).slice(0, 10);
      } else if (route.kind !== "reverse" && response.toolUsed === "csv_catalog" && response.audit?.status === "success" &&
          typeof summary?.courseCode === "string" && Array.isArray(toolRequest?.fields) &&
          (!toolRequest.fields.length || toolRequest.fields.includes("Học phần điều kiện"))) {
        state.conditionTargets = [summary.courseCode.toUpperCase()];
      } else if (response.toolUsed === "csv_catalog" && response.audit?.status === "success" &&
          typeof summary?.courseCode === "string" && state.conditionTargets?.includes(summary.courseCode.toUpperCase())) {
        state.conditionTargets = [summary.courseCode.toUpperCase()];
      } else if (["course", "comparison", "program", "reverse"].includes(route.kind)) delete state.conditionTargets;
      await this.contexts.save(conversationId, state);
    } else if (!stored) await this.contexts.save(conversationId, state);
    return response;
  }

  private async replyCore({ message, conversationId }: ChatRequest, originalMessage: string,
    scopeOverride?: ProgramScope, selection?: ProgramSelection, temporaryProgramMention = false,
    pendingTokens = 0): Promise<AgentReply> {
    const route = intentRouter.route(message);
    if (route.kind === "clarify" && !route.excludedRequest) {
      const exact = await replyForExactCourseName(message);
      if (exact) {
        await this.persistConversation(conversationId, originalMessage, exact.reply);
        return exact;
      }
    }
    const fixedReplies: Partial<Record<typeof route.kind, string>> = {
      greeting: "Chào bạn! Mình hỗ trợ tra cứu thông tin, điều kiện và cây học phần HUST.",
      outside: "Mình chỉ hỗ trợ tra cứu học phần HUST và điều kiện học phần. Bạn có thể hỏi về một môn cụ thể nhé.",
      clarify: route.excludedRequest
        ? "Mình chỉ hỗ trợ tra cứu học phần. Bạn vui lòng tách câu hỏi về môn học khỏi yêu cầu khác nhé."
        : "Bạn muốn tra cứu học phần hoặc điều kiện của môn nào? Cho mình thêm thông tin nhé.",
      comparison: route.courseCodes.length < 2 ? "Bạn cho mình ít nhất hai mã học phần cần so sánh nhé." : undefined,
      availability: "Mình chưa có dữ liệu xác thực về học kỳ hoặc lớp đang mở.",
      eligibility: "Mình chưa có kết quả học tập của bạn để kết luận đủ điều kiện đăng ký. Bạn có thể hỏi điều kiện của môn cụ thể."
    };
    const fixed = fixedReplies[route.kind];
    if (fixed) {
      const reply = fixed + (route.excludedRequest ? " Mình không xử lý yêu cầu ngoài phạm vi tra cứu học phần." : "");
      await this.persistConversation(conversationId, originalMessage, reply);
      return { intent: route.intent, toolUsed: "none", reply, audit: { status: "success" } };
    }
    const safeMessage = route.safeText;
    const addScopeNotice = (result: AgentReply): AgentReply => {
      const summary = result.audit?.toolResponseSummary as { total?: unknown } | undefined;
      const request = result.audit?.toolRequest as { scope?: unknown } | undefined;
      const notices: string[] = [];
      const hasProgramResult = result.toolUsed === "program_catalog" && typeof summary?.total === "number";
      const hasScopedGraph = result.toolUsed === "csv_catalog" && typeof request?.scope === "string" &&
        request.scope !== "toàn bộ snapshot CSV";
      if (temporaryProgramMention && result.audit?.status === "success" && (hasProgramResult || hasScopedGraph)) {
        notices.push("Tên chương trình/module trong câu hỏi chỉ dùng cho lượt này; bộ lọc đã lưu không thay đổi. Để ghi nhớ, gửi “Chọn chương trình [tên]” hoặc “Chọn module [tên]”.");
      }
      if (route.excludedRequest) notices.push("Mình không xử lý yêu cầu ngoài phạm vi tra cứu học phần.");
      return notices.length ? { ...result, reply: [result.reply, ...notices].join("\n") } : result;
    };
    if (route.kind === "reverse") {
      const response = addScopeNotice(await replyFromConditionMentions(safeMessage, route.courseCodes, scopeOverride));
      await this.persistConversation(conversationId, originalMessage, response.reply);
      return response;
    }
    if (route.intent === "course_search" && (route.kind === "course" || route.kind === "program") &&
        isForwardConditionGraphQuestion(safeMessage)) {
      const response = addScopeNotice(await replyFromForwardConditionGraph(safeMessage, route.courseCodes, scopeOverride));
      await this.persistConversation(conversationId, originalMessage, response.reply);
      return response;
    }
    if (route.kind === "program") {
      const response = addScopeNotice(await replyFromPrograms(safeMessage, route.courseCodes, undefined, selection));
      await this.persistConversation(conversationId, originalMessage, response.reply);
      return response;
    }
    const command = /^(?:\/csv(?=\s|$)|csv:)\s*([\s\S]*)$/i.exec(safeMessage.trim());
    const needs = /^(?:\/rag(?=\s|$)|(?:tìm môn|tim mon):)\s*([\s\S]*)$/i.exec(safeMessage.trim());
    const question = command ? command[1].trim() : safeMessage;
    const fieldOnly = parseCatalogQuestion(question).followUp;
    const previousCode = conversationId && fieldOnly
      ? await this.lastCsvCourse(conversationId) : undefined;
    if (command || fieldOnly || (!needs && route.intent === "course_search")) {
      const result: AgentReply = fieldOnly && !command && !previousCode
        ? { intent: "course_search", toolUsed: "none", reply: "Bạn muốn hỏi về học phần nào? Cho mình mã hoặc tên môn nhé." }
        : await replyFromCsv(question, undefined, previousCode);
      const response = addScopeNotice(result);
      await this.persistConversation(conversationId, originalMessage, response.reply);
      return response;
    }
    const settings = await this.runtimeSettings.getRuntimeSettings();
    if (needs) {
      const result = await this.replyToDiscovery(needs[1].trim(), conversationId, settings, pendingTokens);
      const response = addScopeNotice(result);
      await this.persistConversation(conversationId, originalMessage, response.reply);
      return response;
    }
    const result = await this.replyToDependencyTree(route, safeMessage, scopeOverride);

    const response = addScopeNotice(result);
    await this.persistConversation(conversationId, originalMessage, response.reply);
    return response;
  }

  private async replyToDiscovery(query: string, conversationId: string | undefined,
    settings: BotRuntimeSettings, pendingTokens = 0): Promise<AgentReply> {
    const base = { intent: "course_search", toolUsed: "course_discovery" } as const;
    if (!query) return { ...base, toolUsed: "none", reply: "Gửi Tìm môn: kèm kỹ năng bạn muốn học." };
    let data: Discovery;
    try {
      data = await this.discover(query);
    } catch {
      return { ...base, reply: "Chưa đọc được dữ liệu học phần. Bạn vui lòng thử lại sau.",
        audit: toolAudit("tool_error", { query }, { errorCode: "INDEX_UNAVAILABLE" }) };
    }
    const summary = { source: data.source, date: data.date, codes: data.hits.map(hit => hit.code) };
    if (!data.hits.length) return { ...base, reply: renderDiscovery("[]", data),
      audit: toolAudit("success", { query }, summary) };
    const prompt = JSON.stringify({ need: query, evidence: data.hits });
    const attempt = await this.generateWithBudget(conversationId, [], prompt, settings, "discovery", pendingTokens);
    if (!attempt.result) return { ...this.rateLimitedReply(base.intent, base.toolUsed, attempt.rateLimit, { query }, summary),
      reply: renderExcerpts(data) };
    if (!attempt.result.ok) return {
      ...this.modelErrorReply(base.intent, base.toolUsed, attempt.result, { query }, summary),
      reply: renderExcerpts(data)
    };
    const audit = { ...this.generationAudit(attempt.result, "success"), toolRequest: { query }, toolResponseSummary: summary };
    try {
      return { ...base, reply: renderDiscovery(attempt.result.reply, data), audit };
    } catch {
      return { ...base, reply: renderExcerpts(data),
        audit: { ...audit, status: "model_error" } };
    }
  }

  private async replyToDependencyTree(route: IntentRoute, message: string, scopeOverride?: ProgramScope): Promise<AgentReply> {
    if (route.courseCodes.length === 0) {
      return {
        reply: "Bạn cho mình mã học phần để vẽ cây phụ thuộc nhé.",
        intent: route.intent,
        toolUsed: "none",
        audit: { status: "success" }
      };
    }

    if (route.intent === "course_group_tree" && route.courseCodes.length < 2) {
      return {
        reply: "Bạn cho mình ít nhất hai mã học phần để vẽ cây nhóm nhé.",
        intent: route.intent,
        toolUsed: "none",
        audit: { status: "success" }
      };
    }

    const normalized = message.toLocaleLowerCase("vi-VN").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
    if (!/\b(?:toolhub|cay cu)\b/.test(normalized)) {
      if (route.courseCodes.length > 4) {
        return { reply: "Bạn chọn tối đa 4 mã học phần để vẽ trong một lần nhé.", intent: route.intent, toolUsed: "none" };
      }
      const match = normalized.match(/\b(\d+)\s+tang\b/);
      const depth = match ? Number(match[1]) : /\b(?:nhieu tang|gian tiep)\b/.test(normalized) ? 3 : 2;
      if (!Number.isSafeInteger(depth) || depth < 1 || depth > 8) {
        return { reply: "Bạn chọn độ sâu từ 1 đến 8 tầng để vẽ cây nhé.", intent: route.intent, toolUsed: "none" };
      }
      try {
        const scope = scopeOverride ?? await resolveProgramScope(message);
        if (scope.kind === "clarify") return { reply: scope.reply, intent: route.intent, toolUsed: "none" };
        if (scope.kind === "selected") {
          const missingInProgram = route.courseCodes.filter(code => !scope.destinationCodes.has(code));
          if (missingInProgram.length) return {
            reply: `Không tìm thấy ${missingInProgram.join(", ")} trong ${scope.label}. Bạn kiểm tra lại chương trình/module; kết quả này không loại trừ chương trình khác.`,
            intent: route.intent, toolUsed: "none"
          };
        }
        for (const code of route.courseCodes) {
          const check = await findConditionMentions(code, { limit: 1 });
          if (check.hasQuestionMarkVariant) return { reply: `Nguồn có cả ${code} và ${code}?. Bạn vui lòng xác minh mã trước khi vẽ cây.`, intent: route.intent, toolUsed: "none" };
        }
        const graphs = await Promise.all(route.courseCodes.map(code =>
          queryConditionGraph(code, { direction: "forward", maxDepth: depth, maxNodes: 100 })));
        const missing = graphs.filter(graph => graph.nodes.find(node => node.code === graph.root)?.status === "missing");
        const ambiguous = graphs.filter(graph => graph.nodes.find(node => node.code === graph.root)?.status === "ambiguous");
        if (missing.length || ambiguous.length) return {
          reply: [missing.length ? `Chưa tìm thấy mã trong CSV: ${missing.map(graph => graph.root).join(", ")}.` : "",
            ambiguous.length ? `Mã trùng trong CSV, cần kiểm tra: ${ambiguous.map(graph => graph.root).join(", ")}.` : ""].filter(Boolean).join(" "),
          intent: route.intent, toolUsed: "csv_catalog", audit: { status: "success" }
        };
        const svg = Buffer.from(renderConditionTreesSvg(graphs, depth), "utf8");
        const treeId = conditionTreeSvgStore.save(svg);
        const treeUrl = `${env.agentApi.publicBaseUrl}/ai/course-trees/${treeId}.svg`;
        return {
          reply: `Cây điều kiện từ CSV ngày 26/10/2026, tối đa ${depth} tầng (link có hiệu lực 15 phút): ${treeUrl}\n` +
            (scope.kind === "selected" ? `Môn gốc thuộc ${scope.label}; các điều kiện ngoài chương trình vẫn được giữ.\n` : "") +
            "Cây thể hiện VÀ/HOẶC và loại điều kiện; dữ liệu có thể thiếu hoặc bị giới hạn.",
          intent: route.intent, toolUsed: "csv_catalog", courseLinks: [treeUrl],
          audit: toolAudit("success", { courseCodes: route.courseCodes, depth, scope: scope.label },
            { source: "courses.20261026 1.csv", delivery: "temporary_api_svg_link", nodes: graphs.map(graph => graph.nodes.length) })
        };
      } catch (error) {
        logger.warn(`CSV condition tree failed code=${(error as NodeJS.ErrnoException)?.code || "TREE_ERROR"}`);
        return { reply: "Mình chưa thể tạo cây từ CSV. Bạn vui lòng thử lại sau.", intent: route.intent,
          toolUsed: "csv_catalog", audit: { status: "tool_error", toolRequest: { courseCodes: route.courseCodes } } };
      }
    }

    if (/\b(?:chuong trinh|module|mo dun|khoi kien thuc)\b/.test(normalized)) {
      return { reply: "Ảnh ToolHub cũ chưa hỗ trợ lọc theo chương trình/module. Bạn hãy yêu cầu cây CSV để kiểm tra phạm vi.", intent: route.intent, toolUsed: "none" };
    }

    try {
      if (route.intent === "course_dependency_tree") {
        const tree = await this.toolHub.getCourseDependencyTree(route.courseCodes[0]);
        return {
          reply: `Cây phụ thuộc của ${tree.courseCode}: ${tree.url}\nẢnh tham khảo từ ToolHub; chưa xác minh nguồn và phiên bản so với CSV.`,
          intent: route.intent,
          toolUsed: "course_dependency_tree",
          courseLinks: [tree.url],
          audit: toolAudit(
            "success",
            { courseCode: tree.courseCode },
            { courseCode: tree.courseCode, treeUrl: tree.url }
          )
        };
      }

      const tree = await this.toolHub.getCourseGroupDependencyTree(route.courseCodes);
      const treeId = this.trees.save(tree.png);
      const treeUrl = `${env.agentApi.publicBaseUrl}/ai/course-trees/${treeId}.png`;
      return {
        reply:
          `Cây phụ thuộc cho nhóm ${tree.courseCodes.join(", ")} (link có hiệu lực 15 phút): ` +
          treeUrl + "\nẢnh tham khảo từ ToolHub; chưa xác minh nguồn và phiên bản so với CSV.",
        intent: route.intent,
        toolUsed: "course_group_tree",
        courseLinks: [treeUrl],
        audit: toolAudit(
          "success",
          { courseCodes: tree.courseCodes },
          { courseCodes: tree.courseCodes, delivery: "temporary_api_png_link" }
        )
      };
    } catch (error) {
      const status = error instanceof ToolHubError ? error.status : undefined;
      const notFound = status === 404;
      return {
        reply: notFound
          ? "Mình không tìm thấy cây phụ thuộc tương ứng trên ToolHub. Bạn kiểm tra lại mã học phần nhé."
          : "Mình chưa lấy được cây phụ thuộc từ ToolHub. Bạn vui lòng thử lại sau.",
        intent: route.intent,
        toolUsed: route.intent === "course_group_tree"
          ? "course_group_tree"
          : "course_dependency_tree",
        audit: toolAudit(
          "tool_error",
          { courseCodes: route.courseCodes },
          { errorCode: error instanceof ToolHubError ? error.code : "TOOLHUB_UNAVAILABLE" }
        )
      };
    }
  }

  private async generateWithBudget(
    conversationId: string | undefined,
    history: ChatMessage[],
    message: string,
    settings: BotRuntimeSettings,
    purpose?: "discovery" | "understanding" | "planning" | "grounded_answer",
    pendingTokens = 0
  ): Promise<GenerationAttempt> {
    if (
      conversationId &&
      !(await this.budget.canGenerate(conversationId, settings.dailyTokenLimitPerUser, pendingTokens))
    ) {
      return { result: null, rateLimit: "per_user" };
    }

    if (
      settings.dailyTokenLimitGlobal > 0 &&
      this.budget.canGenerateGlobally &&
      !(await this.budget.canGenerateGlobally(settings.dailyTokenLimitGlobal, pendingTokens))
    ) {
      return { result: null, rateLimit: "global" };
    }

    return {
      result: await this.gemini.generate(history, message, {
        ...(purpose ? { purpose } : {}),
        maxOutputTokens: settings.maxOutputTokens,
        responseProfile: settings.responseProfile
      }),
      rateLimit: null
    };
  }

  private generationAudit(
    result: GenerationResult,
    status: AgentAudit["status"]
  ): AgentAudit {
    return {
      status,
      ...(result.modelName ? { modelName: result.modelName } : {}),
      promptTokens: result.usage?.promptTokens || 0,
      completionTokens: result.usage?.completionTokens || 0,
      totalTokens: result.usage?.totalTokens || 0
    };
  }

  private rateLimitedReply(
    intent: AgentIntent,
    toolUsed: AgentTool,
    rateLimit: "per_user" | "global" | null,
    toolRequest?: unknown,
    toolResponseSummary?: unknown
  ): AgentReply {
    return {
      reply: rateLimit === "global"
        ? "Bot đã đạt ngân sách Gemini hôm nay. Vui lòng thử lại vào ngày mai."
        : "Bạn đã dùng hết giới hạn token hôm nay. Vui lòng thử lại vào ngày mai.",
      intent,
      toolUsed,
      audit: {
        status: "rate_limited",
        ...(toolRequest === undefined ? {} : { toolRequest }),
        ...(toolResponseSummary === undefined ? {} : { toolResponseSummary })
      }
    };
  }

  private modelErrorReply(
    intent: AgentIntent,
    toolUsed: AgentTool,
    result: Exclude<GenerationResult, { ok: true }>,
    toolRequest?: unknown,
    toolResponseSummary?: unknown
  ): AgentReply {
    return {
      reply: result.reply,
      intent,
      toolUsed,
      audit: {
        ...this.generationAudit(result, "model_error"),
        ...(toolRequest === undefined ? {} : { toolRequest }),
        ...(toolResponseSummary === undefined ? {} : { toolResponseSummary })
      }
    };
  }

  private async persistConversation(conversationId: string | undefined, message: string, reply: string): Promise<void> {
    // No server-resolved conversation means a stateless response, never a
    // caller-selected userId as the owner of stored conversation history.
    if (!conversationId) return;
    await this.messages.add(conversationId, "user", message);
    await this.messages.add(conversationId, "assistant", reply);
  }
}

export const chatService = new ChatService({ useQueryPlanner: true });
