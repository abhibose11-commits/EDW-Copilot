import { BaseLLMProvider } from './base-provider';
import {
  LLMProvider,
  LLMRequest,
  LLMResponse,
  DataSensitivity,
  Recommendation,
} from '../types';
import { ConnectionManager } from '../../connection/connection-manager';
import { logger } from '../../utils/logger';
import { LLMError } from '../../utils/error-handler';

interface CortexResponse {
  response: string;
}

export class CortexProvider extends BaseLLMProvider {
  readonly name: LLMProvider = 'cortex';
  readonly displayName = 'Snowflake Cortex';
  readonly supportedSensitivity: DataSensitivity[] = [
    'public',
    'internal',
    'confidential',
  ];

  private connectionManager: ConnectionManager;
  private model: string;
  private maxTokens: number;
  private temperature: number;

  constructor(
    connectionManager: ConnectionManager,
    options?: {
      model?: string;
      maxTokens?: number;
      temperature?: number;
    }
  ) {
    super();
    this.connectionManager = connectionManager;
    this.model = options?.model || 'llama3.1-70b';
    this.maxTokens = options?.maxTokens || 4096;
    this.temperature = options?.temperature || 0.3;
  }

  async isAvailable(): Promise<boolean> {
    try {
      if (!this.connectionManager.isConnected()) {
        return false;
      }

      // Test Cortex availability with a simple query
      const client = this.connectionManager.getClient();
      if (!client) {
        return false;
      }

      await client.execute(`SELECT SNOWFLAKE.CORTEX.COMPLETE('${this.model}', 'test') AS test`);
      return true;
    } catch (error) {
      logger.debug('Cortex not available', error);
      return false;
    }
  }

  async execute(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();

    if (!this.hasQuotaRemaining()) {
      throw new LLMError('Daily quota exceeded for Cortex', this.name);
    }

    const client = this.connectionManager.getClient();
    if (!client) {
      throw new LLMError('Not connected to Snowflake', this.name);
    }

    try {
      const systemPrompt = request.systemPrompt || this.buildSystemPrompt(request.task);
      const fullPrompt = this.buildPrompt(systemPrompt, request.input, request.context);

      // Escape single quotes for SQL
      const escapedPrompt = fullPrompt.replace(/'/g, "''");

      const sql = `
        SELECT SNOWFLAKE.CORTEX.COMPLETE(
          '${this.model}',
          '${escapedPrompt}',
          {
            'max_tokens': ${request.maxTokens || this.maxTokens},
            'temperature': ${request.temperature ?? this.temperature}
          }
        ) AS response
      `;

      const result = await client.execute<CortexResponse>(sql);

      if (!result.rows.length || !result.rows[0].response) {
        throw new LLMError('Empty response from Cortex', this.name);
      }

      const responseText = result.rows[0].response;
      const recommendations = this.parseRecommendations(responseText, request.task);

      this.incrementQuota(1);

      return {
        output: responseText,
        provider: this.name,
        recommendations,
        cached: false,
        latencyMs: Date.now() - startTime,
        model: this.model,
      };
    } catch (error) {
      logger.error('Cortex execution failed', error);
      throw error instanceof LLMError
        ? error
        : new LLMError(
            error instanceof Error ? error.message : 'Cortex execution failed',
            this.name,
            error as Error
          );
    }
  }

  private buildPrompt(systemPrompt: string, input: string, context?: string): string {
    let prompt = `${systemPrompt}\n\n`;

    if (context) {
      prompt += `Context:\n${context}\n\n`;
    }

    prompt += `SQL Code:\n\`\`\`sql\n${input}\n\`\`\`\n\n`;
    prompt += 'Please provide your analysis:';

    return prompt;
  }

  private parseRecommendations(response: string, task: string): Recommendation[] {
    const recommendations: Recommendation[] = [];

    // Simple parsing - look for numbered recommendations or bullet points
    const lines = response.split('\n');
    let currentRec: Partial<Recommendation> | null = null;

    for (const line of lines) {
      const trimmedLine = line.trim();

      // Look for numbered items or bullet points
      const match = trimmedLine.match(/^(?:(\d+)\.|[-*•])\s*(.+)/);
      if (match) {
        if (currentRec?.title) {
          recommendations.push(this.finalizeRecommendation(currentRec, task));
        }

        currentRec = {
          id: `rec-${recommendations.length + 1}`,
          title: match[2],
          description: '',
        };
      } else if (currentRec && trimmedLine) {
        currentRec.description = currentRec.description
          ? `${currentRec.description} ${trimmedLine}`
          : trimmedLine;
      }
    }

    if (currentRec?.title) {
      recommendations.push(this.finalizeRecommendation(currentRec, task));
    }

    return recommendations;
  }

  private finalizeRecommendation(
    rec: Partial<Recommendation>,
    task: string
  ): Recommendation {
    return {
      id: rec.id || `rec-${Date.now()}`,
      type: task === 'optimization' ? 'performance' : 'best-practice',
      severity: 'info',
      title: rec.title || 'Recommendation',
      description: rec.description || '',
    };
  }

  setModel(model: string): void {
    this.model = model;
  }
}
