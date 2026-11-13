import { env } from "../config/env";
import { interactionRepository } from "../repositories/interactionRepository";

type TokenUsageStore = {
  getDailyTotalTokens(conversationId: string): Promise<number>;
};

type TokenBudgetOptions = {
  tokenLimit?: number;
  usageStore?: TokenUsageStore;
};

export class TokenBudget {
  private readonly tokenLimit: number;
  private readonly usageStore: TokenUsageStore;

  constructor(options: TokenBudgetOptions = {}) {
    this.tokenLimit = options.tokenLimit || env.agent.dailyTokenLimitPerUser;
    this.usageStore = options.usageStore || interactionRepository;
  }

  async canGenerate(conversationId: string): Promise<boolean> {
    const usedTokens = await this.usageStore.getDailyTotalTokens(conversationId);
    return usedTokens < this.tokenLimit;
  }
}

export const tokenBudget = new TokenBudget();
