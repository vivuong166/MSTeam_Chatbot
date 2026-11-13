export type AgentIntent =
  | "course_search"
  | "course_dependency_tree"
  | "course_group_tree"
  | "general";

export type AgentTool =
  | "search_courses"
  | "course_dependency_tree"
  | "course_group_tree"
  | "none";

export type InteractionOutcome =
  | "success"
  | "tool_error"
  | "model_error"
  | "rate_limited";

export type AgentAudit = {
  status: InteractionOutcome;
  finalPrompt?: unknown;
  toolRequest?: unknown;
  toolResponseSummary?: unknown;
  modelName?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

export type AgentReply = {
  reply: string;
  intent: AgentIntent;
  toolUsed: AgentTool;
  courseLinks?: string[];
  audit?: AgentAudit;
};
