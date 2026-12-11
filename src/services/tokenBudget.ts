import { env } from "../config/env";
import { interactionRepository } from "../repositories/interactionRepository";

type TokenUsageStore = {
  getDailyTotalTokens(conversationId: string): Promise<number>;
  getGlobalDailyTotalTokens?(): Promise<number>;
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

  async canGenerate(conversationId: string, tokenLimit = this.tokenLimit, pendingTokens = 0): Promise<boolean> {
    const usedTokens = await this.usageStore.getDailyTotalTokens(conversationId);
    return usedTokens + Math.max(0, pendingTokens) < tokenLimit;
  }

  async canGenerateGlobally(tokenLimit: number, pendingTokens = 0): Promise<boolean> {
    if (tokenLimit <= 0 || !this.usageStore.getGlobalDailyTotalTokens) {
      return true;
    }

    const usedTokens = await this.usageStore.getGlobalDailyTotalTokens();
    return usedTokens + Math.max(0, pendingTokens) < tokenLimit;
  }
}

export const tokenBudget = new TokenBudget();
