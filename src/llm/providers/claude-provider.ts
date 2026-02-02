import { BaseLLMProvider } from './base-provider';
import {
  LLMProvider,
  LLMRequest,
  LLMResponse,
  DataSensitivity,
  Recommendation,
} from '../types';
import { SecretStorage } from '../../auth/secret-storage';
import { logger } from '../../utils/logger';
import { LLMError } from '../../utils/error-handler';

interface ClaudeMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ClaudeRequest {
  model: string;
  max_tokens: number;
  system?: string;
  messages: ClaudeMessage[];
  temperature?: number;
}

interface ClaudeResponse {
  id: string;
  type: string;
  role: string;
  content: Array<{
    type: string;
    text: string;
  }>;
  model: string;
  stop_reason: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
}

export class ClaudeProvider extends BaseLLMProvider {
  readonly name: LLMProvider = 'claude';
  readonly displayName = 'Claude API';
  readonly supportedSensitivity: DataSensitivity[] = ['public', 'internal'];

  private secretStorage: SecretStorage;
  private model: string;
  private maxTokens: number;
  private temperature: number;
  private apiEndpoint = 'https://api.anthropic.com/v1/messages';

  constructor(
    secretStorage: SecretStorage,
    options?: {
      model?: string;
      maxTokens?: number;
      temperature?: number;
    }
  ) {
    super();
    this.secretStorage = secretStorage;
    this.model = options?.model || 'claude-3-5-sonnet-20241022';
    this.maxTokens = options?.maxTokens || 4096;
    this.temperature = options?.temperature || 0.3;
    this.dailyLimit = 100; // Conservative limit for Claude API
  }

  async isAvailable(): Promise<boolean> {
    try {
      const apiKey = await this.secretStorage.getClaudeApiKey();
      return !!apiKey;
    } catch {
      return false;
    }
  }

  async execute(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();

    if (!this.hasQuotaRemaining()) {
      throw new LLMError('Daily quota exceeded for Claude', this.name);
    }

    const apiKey = await this.secretStorage.getClaudeApiKey();
    if (!apiKey) {
      throw new LLMError('Claude API key not configured', this.name);
    }

    try {
      const systemPrompt = request.systemPrompt || this.buildSystemPrompt(request.task);
      const userMessage = this.buildUserMessage(request.input, request.context);

      const claudeRequest: ClaudeRequest = {
        model: this.model,
        max_tokens: request.maxTokens || this.maxTokens,
        system: systemPrompt,
        messages: [{ role: 'user', content: userMessage }],
        temperature: request.temperature ?? this.temperature,
      };

      const response = await fetch(this.apiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(claudeRequest),
        signal: AbortSignal.timeout(60000), // 1 minute timeout
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage = (errorData as Record<string, unknown>).error?.toString() || response.statusText;
        throw new LLMError(`Claude API error: ${response.status} ${errorMessage}`, this.name);
      }

      const data = await response.json() as ClaudeResponse;

      if (!data.content?.length || !data.content[0].text) {
        throw new LLMError('Empty response from Claude', this.name);
      }

      const responseText = data.content[0].text;
      const recommendations = this.parseRecommendations(responseText, request.task);

      this.incrementQuota(1);

      return {
        output: responseText,
        provider: this.name,
        recommendations,
        cached: false,
        latencyMs: Date.now() - startTime,
        model: this.model,
        usage: {
          promptTokens: data.usage.input_tokens,
          completionTokens: data.usage.output_tokens,
          totalTokens: data.usage.input_tokens + data.usage.output_tokens,
        },
      };
    } catch (error) {
      logger.error('Claude execution failed', error);
      throw error instanceof LLMError
        ? error
        : new LLMError(
            error instanceof Error ? error.message : 'Claude execution failed',
            this.name,
            error as Error
          );
    }
  }

  private buildUserMessage(input: string, context?: string): string {
    let message = '';

    if (context) {
      message += `Context:\n${context}\n\n`;
    }

    message += `SQL Code:\n\`\`\`sql\n${input}\n\`\`\`\n\n`;
    message += 'Please provide your analysis:';

    return message;
  }

  private parseRecommendations(response: string, task: string): Recommendation[] {
    const recommendations: Recommendation[] = [];

    // Parse recommendations from the response
    const lines = response.split('\n');
    let currentRec: Partial<Recommendation> | null = null;

    for (const line of lines) {
      const trimmedLine = line.trim();

      // Look for numbered items, bullet points, or headers
      const numMatch = trimmedLine.match(/^(?:(\d+)\.|[-*•]|#{1,3})\s*(.+)/);
      if (numMatch) {
        if (currentRec?.title) {
          recommendations.push(this.finalizeRecommendation(currentRec, task));
        }

        currentRec = {
          id: `rec-${recommendations.length + 1}`,
          title: numMatch[2].replace(/\*\*/g, ''), // Remove markdown bold
          description: '',
        };
      } else if (currentRec && trimmedLine && !trimmedLine.startsWith('```')) {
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
    // Infer severity from keywords
    let severity: 'info' | 'warning' | 'error' = 'info';
    const lowerTitle = (rec.title || '').toLowerCase();
    const lowerDesc = (rec.description || '').toLowerCase();

    if (lowerTitle.includes('critical') || lowerTitle.includes('must') || lowerDesc.includes('security')) {
      severity = 'error';
    } else if (lowerTitle.includes('should') || lowerTitle.includes('recommend')) {
      severity = 'warning';
    }

    // Infer type from content
    let type: 'performance' | 'security' | 'standards' | 'readability' | 'optimization' | 'best-practice' = 'best-practice';
    if (lowerTitle.includes('performance') || lowerTitle.includes('optimize') || lowerTitle.includes('slow')) {
      type = 'performance';
    } else if (lowerTitle.includes('security') || lowerTitle.includes('injection')) {
      type = 'security';
    } else if (lowerTitle.includes('naming') || lowerTitle.includes('convention')) {
      type = 'standards';
    }

    return {
      id: rec.id || `rec-${Date.now()}`,
      type,
      severity,
      title: rec.title || 'Recommendation',
      description: rec.description || '',
    };
  }

  setModel(model: string): void {
    this.model = model;
  }
}
