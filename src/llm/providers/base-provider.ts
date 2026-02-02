import {
  ILLMProvider,
  LLMProvider,
  LLMRequest,
  LLMResponse,
  DataSensitivity,
  QuotaStatus,
  TokenUsage,
} from '../types';
import { logger } from '../../utils/logger';

export abstract class BaseLLMProvider implements ILLMProvider {
  abstract readonly name: LLMProvider;
  abstract readonly displayName: string;
  abstract readonly supportedSensitivity: DataSensitivity[];

  protected quotaUsed = 0;
  protected dailyLimit = 1000;
  protected lastResetDate: Date = new Date();

  abstract isAvailable(): Promise<boolean>;
  abstract execute(request: LLMRequest): Promise<LLMResponse>;

  getQuotaStatus(): QuotaStatus {
    this.checkAndResetQuota();
    return {
      provider: this.name,
      dailyLimit: this.dailyLimit,
      dailyUsed: this.quotaUsed,
      remainingToday: Math.max(0, this.dailyLimit - this.quotaUsed),
      resetTime: this.getNextResetTime(),
    };
  }

  protected checkAndResetQuota(): void {
    const now = new Date();
    const lastReset = this.lastResetDate;

    // Reset quota if it's a new day
    if (
      now.getDate() !== lastReset.getDate() ||
      now.getMonth() !== lastReset.getMonth() ||
      now.getFullYear() !== lastReset.getFullYear()
    ) {
      this.quotaUsed = 0;
      this.lastResetDate = now;
      logger.debug(`Quota reset for provider: ${this.name}`);
    }
  }

  protected getNextResetTime(): Date {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);
    return tomorrow;
  }

  protected incrementQuota(tokens: number = 1): void {
    this.checkAndResetQuota();
    this.quotaUsed += tokens;
  }

  protected hasQuotaRemaining(): boolean {
    this.checkAndResetQuota();
    return this.quotaUsed < this.dailyLimit;
  }

  supportsDataSensitivity(sensitivity: DataSensitivity): boolean {
    return this.supportedSensitivity.includes(sensitivity);
  }

  protected buildSystemPrompt(task: string): string {
    const prompts: Record<string, string> = {
      analysis: `You are an expert SQL analyst specializing in Snowflake. Analyze the provided SQL code for:
1. Performance issues (missing indexes, inefficient joins, unnecessary subqueries)
2. Best practices violations
3. Security concerns
4. Readability improvements

Provide specific, actionable recommendations with code examples.`,

      optimization: `You are an expert SQL optimization specialist for Snowflake. Your task is to:
1. Identify performance bottlenecks
2. Suggest query rewrites for better performance
3. Recommend clustering keys and materialized views
4. Optimize join order and filter pushdown

Provide the optimized SQL code with explanations for each change.`,

      documentation: `You are a technical documentation specialist. Generate comprehensive documentation for the provided SQL code including:
1. Purpose and business logic
2. Input/output description
3. Table dependencies
4. Column definitions
5. Usage examples

Format the output in clear, professional markdown.`,

      explanation: `You are a SQL educator. Explain the provided SQL code in simple terms:
1. What the query does step by step
2. How the data flows through the query
3. Key concepts being used
4. Common use cases

Make the explanation accessible to developers of all skill levels.`,

      chat: `You are EDW Copilot, an AI assistant for Snowflake data engineering. Help with:
1. SQL syntax and best practices
2. Snowflake-specific features
3. Performance optimization
4. Data modeling questions

Be concise but thorough in your responses.`,

      standards: `You are a code quality analyst for Snowflake SQL. Check the code against enterprise standards:
1. Naming conventions (snake_case, prefixes)
2. Required audit columns
3. Transaction handling
4. Comment requirements

List violations with specific line numbers and fixes.`,
    };

    return prompts[task] || prompts.chat;
  }

  protected parseTokenUsage(response: unknown): TokenUsage | undefined {
    if (!response || typeof response !== 'object') {
      return undefined;
    }

    const obj = response as Record<string, unknown>;

    if ('usage' in obj && typeof obj.usage === 'object' && obj.usage) {
      const usage = obj.usage as Record<string, number>;
      return {
        promptTokens: usage.prompt_tokens || 0,
        completionTokens: usage.completion_tokens || 0,
        totalTokens: usage.total_tokens || 0,
      };
    }

    return undefined;
  }

  protected createErrorResponse(error: Error, startTime: number): LLMResponse {
    return {
      output: `Error: ${error.message}`,
      provider: this.name,
      cached: false,
      latencyMs: Date.now() - startTime,
    };
  }
}
