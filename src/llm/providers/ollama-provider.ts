import { BaseLLMProvider } from './base-provider';
import {
  LLMProvider,
  LLMRequest,
  LLMResponse,
  DataSensitivity,
  Recommendation,
} from '../types';
import { logger } from '../../utils/logger';
import { LLMError } from '../../utils/error-handler';

interface OllamaGenerateRequest {
  model: string;
  prompt: string;
  system?: string;
  stream: boolean;
  options?: {
    temperature?: number;
    num_predict?: number;
  };
}

interface OllamaGenerateResponse {
  model: string;
  response: string;
  done: boolean;
  context?: number[];
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider extends BaseLLMProvider {
  readonly name: LLMProvider = 'ollama';
  readonly displayName = 'Local Llama (Ollama)';
  readonly supportedSensitivity: DataSensitivity[] = [
    'public',
    'internal',
    'confidential',
    'restricted',
  ];

  private endpoint: string;
  private model: string;
  private maxTokens: number;
  private temperature: number;

  constructor(options?: {
    endpoint?: string;
    model?: string;
    maxTokens?: number;
    temperature?: number;
  }) {
    super();
    this.endpoint = options?.endpoint || 'http://localhost:11434';
    this.model = options?.model || 'codellama:13b';
    this.maxTokens = options?.maxTokens || 4096;
    this.temperature = options?.temperature || 0.3;
    this.dailyLimit = Number.MAX_SAFE_INTEGER; // No limit for local
  }

  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.endpoint}/api/tags`, {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        return false;
      }

      const data = await response.json() as { models?: Array<{ name: string }> };
      const models = data.models || [];

      // Check if our model is available
      const modelName = this.model.split(':')[0];
      return models.some(m => m.name.startsWith(modelName));
    } catch (error) {
      logger.debug('Ollama not available', error);
      return false;
    }
  }

  async execute(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();

    try {
      const systemPrompt = request.systemPrompt || this.buildSystemPrompt(request.task);

      const ollamaRequest: OllamaGenerateRequest = {
        model: this.model,
        prompt: this.buildPrompt(request.input, request.context),
        system: systemPrompt,
        stream: false,
        options: {
          temperature: request.temperature ?? this.temperature,
          num_predict: request.maxTokens || this.maxTokens,
        },
      };

      const response = await fetch(`${this.endpoint}/api/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(ollamaRequest),
        signal: AbortSignal.timeout(120000), // 2 minute timeout
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new LLMError(`Ollama request failed: ${response.status} ${errorText}`, this.name);
      }

      const data = await response.json() as OllamaGenerateResponse;

      if (!data.response) {
        throw new LLMError('Empty response from Ollama', this.name);
      }

      const recommendations = this.parseRecommendations(data.response, request.task);

      return {
        output: data.response,
        provider: this.name,
        recommendations,
        cached: false,
        latencyMs: Date.now() - startTime,
        model: this.model,
        usage: {
          promptTokens: data.prompt_eval_count || 0,
          completionTokens: data.eval_count || 0,
          totalTokens: (data.prompt_eval_count || 0) + (data.eval_count || 0),
        },
      };
    } catch (error) {
      logger.error('Ollama execution failed', error);
      throw error instanceof LLMError
        ? error
        : new LLMError(
            error instanceof Error ? error.message : 'Ollama execution failed',
            this.name,
            error as Error
          );
    }
  }

  private buildPrompt(input: string, context?: string): string {
    let prompt = '';

    if (context) {
      prompt += `Context:\n${context}\n\n`;
    }

    prompt += `SQL Code:\n\`\`\`sql\n${input}\n\`\`\`\n\n`;
    prompt += 'Please provide your analysis:';

    return prompt;
  }

  private parseRecommendations(response: string, task: string): Recommendation[] {
    const recommendations: Recommendation[] = [];

    // Parse recommendations from the response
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

  async pullModel(modelName?: string): Promise<void> {
    const model = modelName || this.model;
    logger.info(`Pulling Ollama model: ${model}`);

    const response = await fetch(`${this.endpoint}/api/pull`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: model }),
    });

    if (!response.ok) {
      throw new LLMError(`Failed to pull model: ${response.status}`, this.name);
    }
  }

  setEndpoint(endpoint: string): void {
    this.endpoint = endpoint;
  }

  setModel(model: string): void {
    this.model = model;
  }
}
