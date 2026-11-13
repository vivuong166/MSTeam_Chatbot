import { intentRouter, type IntentRoute } from "./intentRouter";
import { buildCoursePrompt } from "./promptBuilder";
import type { AgentAudit, AgentIntent, AgentReply, AgentTool } from "../domain/agent";
import type { ChatRequest } from "../domain/chat";
import type { ChatMessage, ChatRole } from "../domain/chat";
import type { CourseSearchResult } from "../domain/course";
import { messageRepository } from "../repositories/messageRepository";
import { geminiClient, type GenerationResult } from "../services/geminiClient";
import { ToolHubError, toolHubClient } from "../services/toolhubClient";
import { svgTreeStore } from "../services/svgTreeStore";
import { tokenBudget } from "../services/tokenBudget";
import { env } from "../config/env";
import { logger } from "../utils/logger";

type MessageRepository = {
  getRecent(userId: string): Promise<ChatMessage[]>;
  add(userId: string, role: ChatRole, content: string): Promise<void>;
};

type GeminiClient = {
  generate(history: ChatMessage[], message: string): Promise<GenerationResult>;
};

type ToolHubClient = {
  searchCourses(query: string): Promise<CourseSearchResult[]>;
  getCourseDependencyTree(courseCode: string): Promise<{ courseCode: string; url: string }>;
  getCourseGroupDependencyTree(courseCodes: string[]): Promise<{ courseCodes: string[]; svg: string }>;
};

type SvgTreeStore = {
  save(svg: string): string;
};

type TokenBudget = {
  canGenerate(conversationId: string): Promise<boolean>;
};

type ChatServiceDependencies = {
  messageRepository?: MessageRepository;
  geminiClient?: GeminiClient;
  toolHubClient?: ToolHubClient;
  svgTreeStore?: SvgTreeStore;
  tokenBudget?: TokenBudget;
};

const MAX_COURSE_CHOICES = 3;

function summarizeCourses(courses: CourseSearchResult[]): Array<Record<string, string | null>> {
  return courses.slice(0, 5).map((course) => ({
    courseCode: course.courseCode,
    name: course.name,
    credits: course.credits,
    prerequisites: course.prerequisites
  }));
}

function toolAudit(
  status: AgentAudit["status"],
  toolRequest: unknown,
  toolResponseSummary: unknown
): AgentAudit {
  return { status, toolRequest, toolResponseSummary };
}

function normalizeCourseCode(value: string | null): string {
  return value?.trim().toUpperCase() || "";
}

function formatCourseChoice(course: CourseSearchResult): string {
  const code = course.courseCode || "Không rõ mã";
  return course.name ? `${code} — ${course.name}` : code;
}

function buildAmbiguousCourseReply(courses: CourseSearchResult[]): string {
  const choices = courses.slice(0, MAX_COURSE_CHOICES).map(formatCourseChoice);
  return [
    "Mình tìm thấy một số học phần có thể phù hợp:",
    ...choices.map((choice) => `- ${choice}`),
    "Bạn cho mình mã học phần chính xác để mình trả lời đúng nhé."
  ].join("\n");
}

export class ChatService {
  private readonly messages: MessageRepository;
  private readonly gemini: GeminiClient;
  private readonly toolHub: ToolHubClient;
  private readonly trees: SvgTreeStore;
  private readonly budget: TokenBudget;

  constructor(dependencies: ChatServiceDependencies = {}) {
    this.messages = dependencies.messageRepository || messageRepository;
    this.gemini = dependencies.geminiClient || geminiClient;
    this.toolHub = dependencies.toolHubClient || toolHubClient;
    this.trees = dependencies.svgTreeStore || svgTreeStore;
    this.budget = dependencies.tokenBudget || tokenBudget;
  }

  async reply({ userId, message, conversationId }: ChatRequest): Promise<AgentReply> {
    const route = intentRouter.route(message);
    const result = route.intent === "course_search"
      ? await this.replyToCourseSearch(route, message, conversationId)
      : route.intent === "general"
        ? await this.replyToGeneralQuestion(userId, message, conversationId)
        : await this.replyToDependencyTree(route);

    await this.persistConversation(userId, message, result.reply);
    return result;
  }

  private async replyToGeneralQuestion(
    userId: string,
    message: string,
    conversationId?: string
  ): Promise<AgentReply> {
    const history = await this.messages.getRecent(userId);
    const result = await this.generateWithBudget(conversationId, history, message);

    if (!result) {
      return this.rateLimitedReply("general", "none");
    }

    if (!result.ok) {
      return this.modelErrorReply("general", "none", result);
    }

    return {
      reply: result.reply,
      intent: "general",
      toolUsed: "none",
      audit: this.generationAudit(result, "success")
    };
  }

  private async replyToCourseSearch(
    route: IntentRoute,
    message: string,
    conversationId?: string
  ): Promise<AgentReply> {
    const query = route.searchQuery;
    if (!query) {
      return {
        reply: "Bạn cho mình mã hoặc tên học phần cần tra cứu nhé.",
        intent: "course_search",
        toolUsed: "none",
        audit: { status: "success" }
      };
    }

    let courses: CourseSearchResult[];
    try {
      courses = await this.toolHub.searchCourses(query);
    } catch (error) {
      const code = error instanceof ToolHubError ? error.code : "TOOLHUB_UNAVAILABLE";
      logger.warn(`ToolHub course search failed code=${code}`);
      return {
        reply: "Mình chưa lấy được dữ liệu học phần từ ToolHub. Bạn vui lòng thử lại sau.",
        intent: "course_search",
        toolUsed: "search_courses",
        audit: toolAudit("tool_error", { query }, { errorCode: code })
      };
    }

    if (courses.length === 0) {
      return {
        reply: "Mình chưa tìm thấy học phần phù hợp trên ToolHub. Bạn kiểm tra lại mã hoặc tên môn nhé.",
        intent: "course_search",
        toolUsed: "search_courses",
        audit: toolAudit("success", { query }, { courses: [] })
      };
    }

    const requestedCode = route.courseCodes[0];
    const exactMatches = requestedCode
      ? courses.filter((course) => normalizeCourseCode(course.courseCode) === requestedCode)
      : [];

    if (exactMatches.length !== 1) {
      return {
        reply: buildAmbiguousCourseReply(courses),
        intent: "course_search",
        toolUsed: "search_courses",
        audit: toolAudit("success", { query }, { courses: summarizeCourses(courses) })
      };
    }

    const toolRequest = { query };
    const toolResponseSummary = { courses: summarizeCourses(courses) };
    const result = await this.generateWithBudget(
      conversationId,
      [],
      buildCoursePrompt(message, exactMatches[0])
    );

    if (!result) {
      return this.rateLimitedReply("course_search", "search_courses", toolRequest, toolResponseSummary);
    }

    if (!result.ok) {
      return this.modelErrorReply("course_search", "search_courses", result, toolRequest, toolResponseSummary);
    }

    return {
      reply: result.reply,
      intent: "course_search",
      toolUsed: "search_courses",
      audit: {
        ...this.generationAudit(result, "success"),
        toolRequest,
        toolResponseSummary
      }
    };
  }

  private async replyToDependencyTree(route: IntentRoute): Promise<AgentReply> {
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

    try {
      if (route.intent === "course_dependency_tree") {
        const tree = await this.toolHub.getCourseDependencyTree(route.courseCodes[0]);
        return {
          reply: `Cây phụ thuộc của ${tree.courseCode}: ${tree.url}`,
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
      const treeId = this.trees.save(tree.svg);
      const treeUrl = `${env.agentApi.publicBaseUrl}/ai/course-trees/${treeId}.svg`;
      return {
        reply:
          `Cây phụ thuộc cho nhóm ${tree.courseCodes.join(", ")} (link có hiệu lực 15 phút): ` +
          treeUrl,
        intent: route.intent,
        toolUsed: "course_group_tree",
        courseLinks: [treeUrl],
        audit: toolAudit(
          "success",
          { courseCodes: tree.courseCodes },
          { courseCodes: tree.courseCodes, delivery: "temporary_api_svg_link" }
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
    message: string
  ): Promise<GenerationResult | null> {
    if (conversationId && !(await this.budget.canGenerate(conversationId))) {
      return null;
    }

    return this.gemini.generate(history, message);
  }

  private generationAudit(
    result: GenerationResult,
    status: AgentAudit["status"]
  ): AgentAudit {
    return {
      status,
      ...(result.promptLog ? { finalPrompt: result.promptLog } : {}),
      ...(result.modelName ? { modelName: result.modelName } : {}),
      promptTokens: result.usage?.promptTokens || 0,
      completionTokens: result.usage?.completionTokens || 0,
      totalTokens: result.usage?.totalTokens || 0
    };
  }

  private rateLimitedReply(
    intent: AgentIntent,
    toolUsed: AgentTool,
    toolRequest?: unknown,
    toolResponseSummary?: unknown
  ): AgentReply {
    return {
      reply: "Bạn đã dùng hết giới hạn token hôm nay. Vui lòng thử lại vào ngày mai.",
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

  private async persistConversation(userId: string, message: string, reply: string): Promise<void> {
    await this.messages.add(userId, "user", message);
    await this.messages.add(userId, "assistant", reply);
  }
}

export const chatService = new ChatService();
