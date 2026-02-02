import { BaseLLMProvider } from './base-provider';
import {
  LLMProvider,
  LLMRequest,
  LLMResponse,
  DataSensitivity,
  Recommendation,
  QueryOptimizationContext,
  PerformanceImpact,
} from '../types';
import { ConnectionManager } from '../../connection/connection-manager';
import { TokenManager } from '../../auth/token-manager';
import { logger } from '../../utils/logger';
import { LLMError } from '../../utils/error-handler';

interface AgentMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface AgentRunRequest {
  model: string;
  messages: AgentMessage[];
  max_tokens?: number;
  temperature?: number;
  stream?: boolean;
}

interface AgentRunResponse {
  id: string;
  type: 'message';
  content: Array<{
    type: 'text';
    text: string;
  }>;
  model: string;
  stop_reason?: 'end_turn' | 'max_tokens';
  usage?: {
    input_tokens: number;
    output_tokens: number;
  };
}

export interface CortexAgentConfig {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  timeout?: number;
}

export class CortexAgentProvider extends BaseLLMProvider {
  readonly name: LLMProvider = 'cortex-agent';
  readonly displayName = 'Snowflake Cortex Agent';
  readonly supportedSensitivity: DataSensitivity[] = [
    'public',
    'internal',
    'confidential',
  ];

  private connectionManager: ConnectionManager;
  private tokenManager?: TokenManager;
  private model: string;
  private maxTokens: number;
  private temperature: number;
  private timeout: number;

  constructor(
    connectionManager: ConnectionManager,
    tokenManager?: TokenManager,
    config?: CortexAgentConfig
  ) {
    super();
    this.connectionManager = connectionManager;
    this.tokenManager = tokenManager;
    this.model = config?.model || 'claude-3-5-sonnet';
    this.maxTokens = config?.maxTokens || 4096;
    this.temperature = config?.temperature || 0.3;
    this.timeout = config?.timeout || 120000;
  }

  async isAvailable(): Promise<boolean> {
    try {
      // Check Snowflake connection
      if (!this.connectionManager.isConnected()) {
        return false;
      }

      // Check authentication availability
      if (this.tokenManager && !this.tokenManager.hasValidToken()) {
        return false;
      }

      return true;
    } catch (error) {
      logger.debug('Cortex Agent not available', error);
      return false;
    }
  }

  async execute(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();

    if (!this.hasQuotaRemaining()) {
      throw new LLMError('Daily quota exceeded for Cortex Agent', this.name);
    }

    try {
      const systemPrompt = request.systemPrompt || this.buildSystemPrompt(request.task);
      const userMessage = this.buildUserMessage(systemPrompt, request.input, request.context);

      // For now, use Cortex Complete via SQL as a fallback
      // The full REST API implementation would be used in production
      const response = await this.executeViaCortexComplete(userMessage, request);

      this.incrementQuota(1);

      return response;
    } catch (error) {
      logger.error('Cortex Agent execution failed', error);
      throw error instanceof LLMError
        ? error
        : new LLMError(
            error instanceof Error ? error.message : 'Cortex Agent execution failed',
            this.name,
            error as Error
          );
    }
  }

  /**
   * Execute query optimization with full context from QueryMetadataService.
   */
  async executeQueryOptimization(
    context: QueryOptimizationContext,
    options?: { aggressive?: boolean }
  ): Promise<LLMResponse & { performanceImpact?: PerformanceImpact }> {
    const startTime = Date.now();

    if (!this.hasQuotaRemaining()) {
      throw new LLMError('Daily quota exceeded for Cortex Agent', this.name);
    }

    try {
      const systemPrompt = this.buildQueryOptimizationPrompt(context, options);
      const userMessage = `Analyze and optimize this query:\n\n${context.queryHistory.queryText}`;

      const response = await this.executeViaCortexComplete(
        `${systemPrompt}\n\n${userMessage}`,
        {
          task: 'query-optimization',
          input: context.queryHistory.queryText,
          sensitivity: 'internal',
        }
      );

      // Parse performance impact from response
      const performanceImpact = this.parsePerformanceImpact(response.output);

      this.incrementQuota(1);

      return {
        ...response,
        performanceImpact,
      };
    } catch (error) {
      logger.error('Query optimization failed', error);
      throw error instanceof LLMError
        ? error
        : new LLMError(
            error instanceof Error ? error.message : 'Query optimization failed',
            this.name,
            error as Error
          );
    }
  }

  /**
   * Execute via Cortex Complete SQL function.
   * This is a simpler approach that works without REST API setup.
   */
  private async executeViaCortexComplete(
    prompt: string,
    request: LLMRequest
  ): Promise<LLMResponse> {
    const startTime = Date.now();
    const client = this.connectionManager.getClient();

    if (!client) {
      throw new LLMError('Not connected to Snowflake', this.name);
    }

    // Escape single quotes for SQL
    const escapedPrompt = prompt.replace(/'/g, "''");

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

    const result = await client.execute<{ response: string }>(sql);

    if (!result.rows.length || !result.rows[0].response) {
      throw new LLMError('Empty response from Cortex', this.name);
    }

    const responseText = result.rows[0].response;
    const recommendations = this.parseRecommendations(responseText);
    const optimizedSQL = this.extractOptimizedSQL(responseText);

    return {
      output: responseText,
      provider: this.name,
      recommendations,
      cached: false,
      latencyMs: Date.now() - startTime,
      model: this.model,
      optimizedSQL,
    };
  }

  /**
   * Build query optimization system prompt with execution metrics.
   */
  private buildQueryOptimizationPrompt(
    context: QueryOptimizationContext,
    options?: { aggressive?: boolean }
  ): string {
    const qh = context.queryHistory;
    const ah = context.accessHistory;

    let prompt = `You are a Snowflake query optimization expert. Analyze the query and its execution metrics to provide optimization recommendations.

## Query Execution Metrics

### Timing
- Total Elapsed Time: ${qh.totalElapsedTime.toLocaleString()}ms
- Execution Time: ${qh.executionTime.toLocaleString()}ms
- Compilation Time: ${qh.compilationTime.toLocaleString()}ms
${qh.queuedProvisioningTime ? `- Queued (Provisioning): ${qh.queuedProvisioningTime.toLocaleString()}ms` : ''}
${qh.queuedOverloadTime ? `- Queued (Overload): ${qh.queuedOverloadTime.toLocaleString()}ms` : ''}

### Data Metrics
- Bytes Scanned: ${this.formatBytes(qh.bytesScanned)}
- Cache Hit Rate: ${(qh.percentageScanFromCache * 100).toFixed(1)}%
- Partitions Scanned: ${qh.partitionsScanned.toLocaleString()} / ${qh.partitionsTotal.toLocaleString()}
${qh.partitionsTotal > 0 ? `- Partition Pruning Efficiency: ${((qh.partitionsTotal - qh.partitionsScanned) / qh.partitionsTotal * 100).toFixed(1)}%` : ''}

### Warehouse
- Name: ${qh.warehouseName}
- Size: ${qh.warehouseSize}

### Spilling (Memory Pressure)
- Spilled to Local Storage: ${this.formatBytes(qh.bytesSpilledToLocalStorage)}
- Spilled to Remote Storage: ${this.formatBytes(qh.bytesSpilledToRemoteStorage)}`;

    // Add data lineage if available
    if (ah && ah.directObjectsAccessed.length > 0) {
      prompt += `\n\n### Tables Accessed`;
      for (const obj of ah.directObjectsAccessed.slice(0, 10)) {
        prompt += `\n- ${obj.objectName}`;
        if (obj.columnNames && obj.columnNames.length > 0) {
          prompt += ` (columns: ${obj.columnNames.slice(0, 5).join(', ')}${obj.columnNames.length > 5 ? '...' : ''})`;
        }
      }
    }

    // Optimization guidelines
    prompt += `\n\n## Optimization Guidelines

1. **Partition Pruning**: If partitions scanned is high relative to total, suggest better filter conditions or clustering keys
2. **Spilling**: If any spilling occurs, suggest warehouse size increase or query restructuring
3. **Cache Hit**: If cache hit is low, consider materialized views or query scheduling
4. **Join Optimization**: Look for opportunities to reorder joins, add filters early, or convert to semi-joins
5. **Aggregation**: Push aggregations earlier in the query plan
6. **Subqueries**: Convert correlated subqueries to JOINs or CTEs
${options?.aggressive ? '7. **Aggressive**: Consider significant query rewrites even if they change the approach' : ''}

## Required Output Format

1. **Root Cause Analysis**: Identify the primary performance bottleneck
2. **Recommendations**: Numbered list of specific optimizations
3. **Optimized SQL**: Provide the optimized query in a \`\`\`sql code block
4. **Expected Impact**: Estimate the performance improvement

Focus on actionable recommendations that can be implemented immediately.`;

    return prompt;
  }

  private buildUserMessage(systemPrompt: string, input: string, context?: string): string {
    let message = systemPrompt + '\n\n';

    if (context) {
      message += `Context:\n${context}\n\n`;
    }

    message += `SQL Code:\n\`\`\`sql\n${input}\n\`\`\`\n\n`;
    message += 'Please provide your analysis:';

    return message;
  }

  private parseRecommendations(response: string): Recommendation[] {
    const recommendations: Recommendation[] = [];
    const lines = response.split('\n');
    let currentRec: Partial<Recommendation> | null = null;

    for (const line of lines) {
      const trimmedLine = line.trim();

      // Look for numbered items
      const match = trimmedLine.match(/^(\d+)\.\s*\*?\*?(.+?)\*?\*?:?\s*(.*)/);
      if (match) {
        if (currentRec?.title) {
          recommendations.push(this.finalizeRecommendation(currentRec));
        }

        currentRec = {
          id: `rec-${recommendations.length + 1}`,
          title: match[2].trim(),
          description: match[3] || '',
        };
      } else if (currentRec && trimmedLine && !trimmedLine.startsWith('```')) {
        currentRec.description = currentRec.description
          ? `${currentRec.description} ${trimmedLine}`
          : trimmedLine;
      }
    }

    if (currentRec?.title) {
      recommendations.push(this.finalizeRecommendation(currentRec));
    }

    return recommendations.slice(0, 10); // Limit to 10 recommendations
  }

  private finalizeRecommendation(rec: Partial<Recommendation>): Recommendation {
    // Determine severity based on keywords
    let severity: Recommendation['severity'] = 'info';
    const text = `${rec.title} ${rec.description}`.toLowerCase();

    if (text.includes('critical') || text.includes('spill') || text.includes('timeout')) {
      severity = 'error';
    } else if (text.includes('performance') || text.includes('slow') || text.includes('inefficient')) {
      severity = 'warning';
    }

    // Determine type based on keywords
    let type: Recommendation['type'] = 'optimization';
    if (text.includes('cluster') || text.includes('partition') || text.includes('index')) {
      type = 'performance';
    } else if (text.includes('security') || text.includes('privilege')) {
      type = 'security';
    }

    return {
      id: rec.id || `rec-${Date.now()}`,
      type,
      severity,
      title: rec.title || 'Recommendation',
      description: rec.description || '',
    };
  }

  private extractOptimizedSQL(response: string): string | undefined {
    // Look for SQL in code blocks
    const sqlMatch = response.match(/```sql\n([\s\S]*?)```/i);
    if (sqlMatch) {
      return sqlMatch[1].trim();
    }

    // Look for SQL after "Optimized SQL:" or similar
    const labelMatch = response.match(/(?:optimized|improved|recommended)\s+(?:sql|query)[:\s]*```([\s\S]*?)```/i);
    if (labelMatch) {
      return labelMatch[1].trim();
    }

    return undefined;
  }

  private parsePerformanceImpact(response: string): PerformanceImpact | undefined {
    const impact: PerformanceImpact = {};

    // Look for percentage speedup mentions
    const speedupMatch = response.match(/(\d+)%?\s*(?:faster|speedup|improvement|reduction)/i);
    if (speedupMatch) {
      impact.estimatedSpeedupPercent = parseInt(speedupMatch[1], 10);
    }

    // Look for clustering key recommendations
    const clusterMatch = response.match(/cluster(?:ing)?\s*(?:key|by)[:\s]*[`']?(\w+(?:\s*,\s*\w+)*)[`']?/gi);
    if (clusterMatch) {
      impact.clusteringKeyRecommendations = clusterMatch.map(m => {
        const keyMatch = m.match(/[`']?(\w+(?:\s*,\s*\w+)*)[`']?$/);
        return keyMatch ? keyMatch[1] : m;
      });
    }

    // Look for materialized view recommendations
    if (response.toLowerCase().includes('materialized view')) {
      impact.materializedViewRecommendations = ['Consider creating a materialized view for frequently accessed aggregations'];
    }

    // Look for warehouse size recommendations
    const warehouseMatch = response.match(/(?:increase|upgrade|use)\s+(?:to\s+)?(?:a\s+)?(\w+)\s+warehouse/i);
    if (warehouseMatch) {
      impact.warehouseSizeRecommendation = warehouseMatch[1].toUpperCase();
    }

    return Object.keys(impact).length > 0 ? impact : undefined;
  }

  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
  }

  setModel(model: string): void {
    this.model = model;
  }
}

// Extended LLMResponse type for query optimization
declare module '../types' {
  interface LLMResponse {
    optimizedSQL?: string;
  }
}
