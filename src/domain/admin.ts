import type { AgentIntent, AgentTool, InteractionOutcome } from "./agent";

export type AdminInteractionStatus = InteractionOutcome | "processing" | "failed";

export type KpiPeriod = {
  from: string;
  to: string;
  timezone: string;
};

export type KpiResponse = {
  period: KpiPeriod;
  totalInteractions: number;
  uniqueUsers: number;
  tool: {
    calls: number;
    successfulCalls: number;
    successRate: number;
  };
  answers: {
    successful: number;
    successRate: number;
  };
  tokens: {
    total: number;
    average: number;
  };
  latencyMs: {
    p50: number | null;
    p95: number | null;
  };
  courseQuestionRate: number;
};

export type AdminInteraction = {
  id: string;
  requestId: string;
  source: "teams" | "api";
  userKey: string;
  sourceMessageId: string | null;
  userMessage: string;
  assistantAnswer: string | null;
  intent: AgentIntent | null;
  toolUsed: AgentTool | null;
  modelName: string | null;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number | null;
  status: AdminInteractionStatus;
  errorCode: string | null;
  hasFinalPrompt: boolean;
  createdAt: string;
};
