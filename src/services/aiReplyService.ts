import { randomUUID } from "crypto";
import type { AgentIntent, AgentReply, AgentTool } from "../domain/agent";
import type { AiReplyRequest } from "../domain/aiReply";
import { chatService } from "../agent/chatService";
import {
  conversationRepository,
  type Conversation,
  type ConversationIdentityType
} from "../repositories/conversationRepository";
import {
  interactionRepository,
  type InteractionStart,
  type StoredInteraction
} from "../repositories/interactionRepository";
import { AppError } from "../utils/appError";
import { createDeduplicationKey } from "../utils/deduplication";
import { logger } from "../utils/logger";
import { localConversationKey } from "../identity/localIdentity";

export type PreparedAiReplyRequest = AiReplyRequest & {
  identityType: "anonymous";
};

export type ProcessedAiReply = {
  agentReply: AgentReply;
  requestId: string;
  userKey: string;
  deduplicated: boolean;
};

type ConversationStore = {
  getOrCreate(
    source: PreparedAiReplyRequest["source"],
    userKey: string,
    identityType: ConversationIdentityType
  ): Promise<Conversation>;
};

type InteractionStore = {
  start(input: {
    requestId: string;
    conversationId: string;
    source: PreparedAiReplyRequest["source"];
    sourceMessageId?: string;
    deduplicationKey: string;
    userMessage: string;
  }): Promise<InteractionStart>;
  complete(interactionId: string, agentReply: AgentReply, latencyMs: number): Promise<void>;
  fail(interactionId: string, errorCode: string, latencyMs: number): Promise<void>;
};

type AgentResponder = {
  reply(input: { userId: string; message: string; conversationId?: string }): Promise<AgentReply>;
};

type AiReplyServiceDependencies = {
  conversationStore?: ConversationStore;
  interactionStore?: InteractionStore;
  agentResponder?: AgentResponder;
  createRequestId?: () => string;
  now?: () => number;
};

function isAgentIntent(value: AgentIntent | null): value is AgentIntent {
  return value === "course_search" ||
    value === "course_dependency_tree" ||
    value === "course_group_tree" ||
    value === "general";
}

function isAgentTool(value: AgentTool | null): value is AgentTool {
  return value === "course_discovery" || value === "csv_catalog" || value === "program_catalog" || value === "search_courses" ||
    value === "course_dependency_tree" ||
    value === "course_group_tree" ||
    value === "none";
}

function duplicateReply(interaction: StoredInteraction): AgentReply {
  if (
    (interaction.status !== "success" &&
      interaction.status !== "tool_error" &&
      interaction.status !== "model_error" &&
      interaction.status !== "rate_limited") ||
    !interaction.reply ||
    !isAgentIntent(interaction.intent) ||
    !isAgentTool(interaction.toolUsed)
  ) {
    throw new AppError(409, "DUPLICATE_MESSAGE", "Tin nhắn này đang được xử lý hoặc đã lỗi");
  }

  return {
    reply: interaction.reply,
    intent: interaction.intent,
    toolUsed: interaction.toolUsed,
    ...(interaction.courseLinks?.length ? { courseLinks: interaction.courseLinks } : {})
  };
}

function errorCode(error: unknown): string {
  return error instanceof AppError ? error.code : "AGENT_PROCESSING_FAILED";
}

export class AiReplyService {
  private readonly conversations: ConversationStore;
  private readonly interactions: InteractionStore;
  private readonly agent: AgentResponder;
  private readonly createRequestId: () => string;
  private readonly now: () => number;

  constructor(dependencies: AiReplyServiceDependencies = {}) {
    this.conversations = dependencies.conversationStore || conversationRepository;
    this.interactions = dependencies.interactionStore || interactionRepository;
    this.agent = dependencies.agentResponder || chatService;
    this.createRequestId = dependencies.createRequestId || randomUUID;
    this.now = dependencies.now || Date.now;
  }

  async reply(input: PreparedAiReplyRequest): Promise<ProcessedAiReply> {
    const startedAt = this.now();
    const requestId = this.createRequestId();
    const conversation = await this.conversations.getOrCreate(
      input.source,
      localConversationKey(input.source, input.userKey, "agent"),
      "anonymous"
    );
    logger.info(`Đã tìm/tạo hội thoại riêng trong database: ${conversation.id}; nguồn=${input.source}`);
    const start = await this.interactions.start({
      requestId,
      conversationId: conversation.id,
      source: input.source,
      ...(input.messageId ? { sourceMessageId: input.messageId } : {}),
      deduplicationKey: createDeduplicationKey({
        source: input.source,
        userKey: conversation.id,
        ...(input.messageId ? { messageId: input.messageId } : {}),
        text: input.text,
        now: startedAt
      }),
      userMessage: input.text
    });

    if (start.kind === "duplicate") {
      return {
        agentReply: duplicateReply(start.interaction),
        requestId: start.interaction.requestId,
        userKey: input.userKey,
        deduplicated: true
      };
    }

    try {
      const agentReply = await this.agent.reply({
        userId: conversation.id,
        message: input.text,
        conversationId: conversation.id
      });
      await this.interactions.complete(start.interactionId, agentReply, this.now() - startedAt);
      return { agentReply, requestId, userKey: input.userKey, deduplicated: false };
    } catch (error) {
      try {
        await this.interactions.fail(start.interactionId, errorCode(error), this.now() - startedAt);
      } catch (persistenceError) {
        logger.error("Unable to mark failed chat interaction", persistenceError);
      }
      throw error;
    }
  }
}

export const aiReplyService = new AiReplyService();
