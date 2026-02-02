import * as vscode from 'vscode';
import {
  ILLMGateway,
  ILLMProvider,
  LLMRequest,
  LLMResponse,
  LLMProvider,
  DataSensitivity,
  QuotaStatus,
  SQLChunk,
  ChunkAnalysisResult,
  SynthesizedResult,
  Recommendation,
  QueryOptimizationContext,
  QueryOptimizationResponse,
  PerformanceImpact,
} from './types';
import { CortexProvider } from './providers/cortex-provider';
import { CortexAgentProvider } from './providers/cortex-agent-provider';
import { OllamaProvider } from './providers/ollama-provider';
import { ClaudeProvider } from './providers/claude-provider';
import { SensitivityClassifier } from './sensitivity/classifier';
import { SensitivityDetector } from './sensitivity/detector';
import { ResponseCache } from './cache';
import { SQLChunker } from './sql-chunker';
import { ConnectionManager } from '../connection/connection-manager';
import { SecretStorage } from '../auth/secret-storage';
import { TokenManager } from '../auth/token-manager';
import { QueryMetadataService } from '../services/query-metadata-service';
import { configManager } from '../utils/config';
import { logger } from '../utils/logger';
import { LLMError, errorHandler } from '../utils/error-handler';

export interface LLMGatewayOptions {
  connectionManager: ConnectionManager;
  secretStorage: SecretStorage;
  tokenManager?: TokenManager;
}

export interface OptimizeByQueryIdOptions {
  aggressive?: boolean;
  includeLineage?: boolean;
}

export class LLMGateway implements ILLMGateway {
  private providers: Map<LLMProvider, ILLMProvider> = new Map();
  private classifier: SensitivityClassifier;
  private detector: SensitivityDetector;
  private cache: ResponseCache;
  private chunker: SQLChunker;
  private connectionManager: ConnectionManager;
  private cortexAgentProvider?: CortexAgentProvider;
  private queryMetadataService?: QueryMetadataService;

  constructor(options: LLMGatewayOptions) {
    this.connectionManager = options.connectionManager;
    this.classifier = new SensitivityClassifier();
    this.detector = new SensitivityDetector();
    this.cache = new ResponseCache();
    this.chunker = new SQLChunker(configManager.getChunkingConfig());

    // Initialize providers
    this.initializeProviders(options);
  }

  private initializeProviders(options: LLMGatewayOptions): void {
    // Cortex provider (requires Snowflake connection)
    const cortexProvider = new CortexProvider(options.connectionManager);
    this.providers.set('cortex', cortexProvider);

    // Cortex Agent provider (for query optimization with execution context)
    this.cortexAgentProvider = new CortexAgentProvider(
      options.connectionManager,
      options.tokenManager,
      {
        model: configManager.getCortexAgentConfig?.()?.model || 'claude-3-5-sonnet',
        timeout: configManager.getCortexAgentConfig?.()?.timeout || 120000,
      }
    );
    this.providers.set('cortex-agent', this.cortexAgentProvider);

    // Initialize QueryMetadataService for query ID optimization
    this.queryMetadataService = new QueryMetadataService(options.connectionManager);

    // Ollama provider (local)
    const llamaConfig = configManager.getLocalLlamaConfig();
    const ollamaProvider = new OllamaProvider({
      endpoint: llamaConfig.endpoint,
      model: llamaConfig.model,
    });
    this.providers.set('ollama', ollamaProvider);

    // Claude provider (cloud fallback)
    const claudeProvider = new ClaudeProvider(options.secretStorage);
    this.providers.set('claude', claudeProvider);

    logger.info('LLM providers initialized');
  }

  async execute(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();

    try {
      // Check cache first
      const cachedResponse = this.cache.get(request);
      if (cachedResponse) {
        return cachedResponse;
      }

      // Classify sensitivity and get allowed providers
      const classification = this.classifier.classify(request.input, request.sensitivity);
      logger.debug(`Sensitivity classification: ${classification.sensitivity}`, classification);

      // Get provider priority for this sensitivity level
      const providerPriority = this.classifier.getProviderPriority(classification.sensitivity);

      // Try each provider in priority order
      let lastError: Error | null = null;
      for (const providerName of providerPriority) {
        const provider = this.providers.get(providerName);
        if (!provider) {
          continue;
        }

        try {
          const isAvailable = await provider.isAvailable();
          if (!isAvailable) {
            logger.debug(`Provider ${providerName} not available, trying next`);
            continue;
          }

          if (!provider.supportsDataSensitivity(classification.sensitivity)) {
            logger.debug(`Provider ${providerName} doesn't support sensitivity ${classification.sensitivity}`);
            continue;
          }

          logger.info(`Executing request with provider: ${providerName}`);
          const response = await provider.execute({
            ...request,
            sensitivity: classification.sensitivity,
          });

          // Cache successful response
          this.cache.set(request, response);

          return response;
        } catch (error) {
          lastError = error as Error;
          logger.warn(`Provider ${providerName} failed, trying next`, error);
        }
      }

      // All providers failed
      throw new LLMError(
        lastError?.message || 'All LLM providers failed',
        'unknown',
        lastError || undefined
      );
    } catch (error) {
      logger.error('LLM Gateway execution failed', error);
      throw error;
    }
  }

  async executeWithChunking(
    sql: string,
    task: 'analysis' | 'optimization',
    onProgress?: (completed: number, total: number) => void
  ): Promise<SynthesizedResult> {
    const chunks = this.chunker.chunk(sql);

    if (chunks.length === 1) {
      // No chunking needed
      const response = await this.execute({
        task,
        input: sql,
        sensitivity: this.detector.detect(sql).sensitivity,
      });

      return {
        summary: response.output,
        recommendations: response.recommendations || [],
        totalChunks: 1,
        processedChunks: 1,
      };
    }

    logger.info(`Processing ${chunks.length} chunks`);

    // Analyze each chunk
    const results: ChunkAnalysisResult[] = [];

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];

      try {
        const response = await this.execute({
          task,
          input: chunk.content,
          sensitivity: this.detector.detect(chunk.content).sensitivity,
          context: this.buildChunkContext(chunk, chunks),
        });

        results.push({
          chunkId: chunk.id,
          analysis: response,
        });
      } catch (error) {
        results.push({
          chunkId: chunk.id,
          analysis: {
            output: '',
            provider: 'ollama',
            cached: false,
            latencyMs: 0,
          },
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }

      onProgress?.(i + 1, chunks.length);
    }

    // Synthesize results
    return this.synthesizeResults(results, chunks);
  }

  private buildChunkContext(chunk: SQLChunk, allChunks: SQLChunk[]): string {
    const context: string[] = [];

    // Add information about dependencies
    if (chunk.dependencies.length > 0) {
      const depChunks = allChunks.filter(c => chunk.dependencies.includes(c.name || ''));
      for (const dep of depChunks) {
        context.push(`Referenced CTE "${dep.name}":\n${dep.content.substring(0, 500)}...`);
      }
    }

    // Add chunk position info
    context.push(`This is chunk ${chunk.id} (lines ${chunk.startLine}-${chunk.endLine})`);
    context.push(`Total chunks: ${allChunks.length}`);

    return context.join('\n\n');
  }

  private synthesizeResults(results: ChunkAnalysisResult[], chunks: SQLChunk[]): SynthesizedResult {
    const allRecommendations: Recommendation[] = [];
    const summaries: string[] = [];
    let processedCount = 0;

    for (const result of results) {
      if (!result.error) {
        processedCount++;

        // Adjust line numbers for recommendations
        const chunk = chunks.find(c => c.id === result.chunkId);
        if (chunk && result.analysis.recommendations) {
          for (const rec of result.analysis.recommendations) {
            if (rec.lineNumber) {
              rec.lineNumber += chunk.startLine - 1;
            }
            if (rec.endLineNumber) {
              rec.endLineNumber += chunk.startLine - 1;
            }
            allRecommendations.push(rec);
          }
        }

        // Add summary
        if (result.analysis.output) {
          summaries.push(`**Chunk ${result.chunkId}:**\n${result.analysis.output}`);
        }
      }
    }

    // Deduplicate recommendations
    const uniqueRecommendations = this.deduplicateRecommendations(allRecommendations);

    return {
      summary: summaries.join('\n\n---\n\n'),
      recommendations: uniqueRecommendations,
      totalChunks: chunks.length,
      processedChunks: processedCount,
    };
  }

  private deduplicateRecommendations(recommendations: Recommendation[]): Recommendation[] {
    const seen = new Set<string>();
    const unique: Recommendation[] = [];

    for (const rec of recommendations) {
      const key = `${rec.title}-${rec.type}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(rec);
      }
    }

    return unique;
  }

  async checkProviderAvailability(provider: LLMProvider): Promise<boolean> {
    const p = this.providers.get(provider);
    if (!p) {
      return false;
    }
    return p.isAvailable();
  }

  getQuotaStatus(): QuotaStatus[] {
    const statuses: QuotaStatus[] = [];
    for (const [name, provider] of this.providers) {
      statuses.push(provider.getQuotaStatus());
    }
    return statuses;
  }

  clearCache(): void {
    this.cache.clear();
  }

  getAvailableProviders(): LLMProvider[] {
    return Array.from(this.providers.keys());
  }

  getProvider(name: LLMProvider): ILLMProvider | undefined {
    return this.providers.get(name);
  }

  getSensitivityDetector(): SensitivityDetector {
    return this.detector;
  }

  getSensitivityClassifier(): SensitivityClassifier {
    return this.classifier;
  }

  getChunker(): SQLChunker {
    return this.chunker;
  }

  // Convenience methods for specific request types
  async analyze(request: { sql: string; requestType: string; context?: unknown }): Promise<LLMResponse> {
    return this.execute({
      task: 'analysis',
      input: request.sql,
      sensitivity: this.detector.detect(request.sql).sensitivity,
      context: typeof request.context === 'string' ? request.context : JSON.stringify(request.context || {}),
    });
  }

  async optimize(request: { sql: string; requestType: string; context?: unknown }): Promise<LLMResponse> {
    const response = await this.execute({
      task: 'optimization',
      input: request.sql,
      sensitivity: this.detector.detect(request.sql).sensitivity,
      context: typeof request.context === 'string' ? request.context : JSON.stringify(request.context || {}),
    });
    return {
      ...response,
      optimizedSql: response.output,
    };
  }

  async chat(request: { message: string; sql?: string; requestType: string; context?: unknown }): Promise<LLMResponse> {
    const input = request.sql ? `${request.message}\n\nSQL:\n${request.sql}` : request.message;
    return this.execute({
      task: 'chat',
      input,
      sensitivity: request.sql ? this.detector.detect(request.sql).sensitivity : 'internal',
      context: typeof request.context === 'string' ? request.context : JSON.stringify(request.context || {}),
    });
  }

  async explain(request: { sql: string; requestType: string }): Promise<LLMResponse> {
    return this.execute({
      task: 'explanation',
      input: request.sql,
      sensitivity: this.detector.detect(request.sql).sensitivity,
    });
  }

  async generate(request: { message: string; requestType: string; context?: unknown }): Promise<LLMResponse> {
    return this.execute({
      task: 'generation',
      input: request.message,
      sensitivity: 'internal',
      context: typeof request.context === 'string' ? request.context : JSON.stringify(request.context || {}),
    });
  }

  async fix(request: { sql: string; requestType: string; context?: unknown }): Promise<LLMResponse> {
    const response = await this.execute({
      task: 'fix',
      input: request.sql,
      sensitivity: this.detector.detect(request.sql).sensitivity,
      context: typeof request.context === 'string' ? request.context : JSON.stringify(request.context || {}),
    });
    return {
      ...response,
      optimizedSql: response.output,
    };
  }

  /**
   * Optimize a query by its Snowflake Query ID.
   * Fetches execution metadata from QUERY_HISTORY and ACCESS_HISTORY,
   * then uses Cortex Agent for intelligent optimization recommendations.
   */
  async optimizeByQueryId(
    queryId: string,
    options?: OptimizeByQueryIdOptions
  ): Promise<QueryOptimizationResponse> {
    const startTime = Date.now();

    if (!this.queryMetadataService) {
      throw new LLMError('QueryMetadataService not initialized', 'cortex-agent');
    }

    if (!this.connectionManager.isConnected()) {
      throw new LLMError('Not connected to Snowflake. Please connect first.', 'cortex-agent');
    }

    try {
      // Fetch query execution context
      logger.info(`Fetching optimization context for query: ${queryId}`);
      const context = await this.queryMetadataService.buildOptimizationContext(queryId);

      // Log source of metadata
      logger.info(`Query metadata source: ${context.source} (${context.source === 'session' ? 'instant' : '45-min latency'})`);

      // Use Cortex Agent provider for optimization
      if (!this.cortexAgentProvider) {
        throw new LLMError('Cortex Agent provider not available', 'cortex-agent');
      }

      const response = await this.cortexAgentProvider.executeQueryOptimization(context, {
        aggressive: options?.aggressive,
      });

      return {
        ...response,
        originalSQL: context.queryHistory.queryText,
        latencyMs: Date.now() - startTime,
      };
    } catch (error) {
      logger.error('Query optimization by ID failed', error);
      throw error instanceof LLMError
        ? error
        : new LLMError(
            error instanceof Error ? error.message : 'Query optimization failed',
            'cortex-agent',
            error as Error
          );
    }
  }

  /**
   * Get the QueryMetadataService instance.
   */
  getQueryMetadataService(): QueryMetadataService | undefined {
    return this.queryMetadataService;
  }

  /**
   * Get the Cortex Agent provider instance.
   */
  getCortexAgentProvider(): CortexAgentProvider | undefined {
    return this.cortexAgentProvider;
  }
}
