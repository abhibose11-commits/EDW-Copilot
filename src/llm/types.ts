export type DataSensitivity = 'public' | 'internal' | 'confidential' | 'restricted';

export type LLMProvider = 'cortex' | 'cortex-agent' | 'ollama' | 'claude' | 'azure-openai';

export type TaskType = 'analysis' | 'optimization' | 'query-optimization' | 'documentation' | 'explanation' | 'chat' | 'standards';

export interface LLMRequest {
  task: TaskType;
  input: string;
  sensitivity: DataSensitivity;
  context?: string;
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
  stream?: boolean;
}

export interface LLMResponse {
  output: string;
  provider: LLMProvider;
  recommendations?: Recommendation[];
  usage?: TokenUsage;
  cached: boolean;
  latencyMs: number;
  model?: string;
}

export interface Recommendation {
  id: string;
  type: RecommendationType;
  severity: Severity;
  title: string;
  description: string;
  suggestion?: string;
  lineNumber?: number;
  endLineNumber?: number;
  autoFix?: CodeFix;
}

export type RecommendationType =
  | 'performance'
  | 'security'
  | 'standards'
  | 'readability'
  | 'optimization'
  | 'best-practice';

export type Severity = 'info' | 'warning' | 'error' | 'critical';

export interface CodeFix {
  startLine: number;
  endLine: number;
  startColumn?: number;
  endColumn?: number;
  replacement: string;
  description?: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ILLMProvider {
  readonly name: LLMProvider;
  readonly displayName: string;
  readonly supportedSensitivity: DataSensitivity[];

  isAvailable(): Promise<boolean>;
  execute(request: LLMRequest): Promise<LLMResponse>;
  getQuotaStatus(): QuotaStatus;
}

export interface ILLMGateway {
  execute(request: LLMRequest): Promise<LLMResponse>;
  checkProviderAvailability(provider: LLMProvider): Promise<boolean>;
  getQuotaStatus(): QuotaStatus[];
  clearCache(): void;
  getAvailableProviders(): LLMProvider[];
}

export interface QuotaStatus {
  provider: LLMProvider;
  dailyLimit: number;
  dailyUsed: number;
  monthlyLimit?: number;
  monthlyUsed?: number;
  remainingToday: number;
  resetTime?: Date;
}

export interface SQLChunk {
  id: string;
  content: string;
  startLine: number;
  endLine: number;
  dependencies: string[];
  type: ChunkType;
  name?: string;
}

export type ChunkType = 'cte' | 'statement' | 'procedure' | 'function' | 'view' | 'table' | 'other';

export interface ChunkAnalysisResult {
  chunkId: string;
  analysis: LLMResponse;
  error?: string;
}

export interface SynthesizedResult {
  summary: string;
  recommendations: Recommendation[];
  optimizedSQL?: string;
  conflicts?: ConflictResolution[];
  totalChunks: number;
  processedChunks: number;
}

export interface ConflictResolution {
  description: string;
  resolution: string;
  affectedChunks: string[];
}

export interface SensitivityDetectionResult {
  sensitivity: DataSensitivity;
  patterns: DetectedPattern[];
  shouldMask: boolean;
}

export interface DetectedPattern {
  type: PIIType;
  count: number;
  locations: PatternLocation[];
}

export type PIIType =
  | 'ssn'
  | 'credit_card'
  | 'api_key'
  | 'employee_id'
  | 'email'
  | 'phone'
  | 'ip_address'
  | 'password'
  | 'private_key';

export interface PatternLocation {
  line: number;
  column: number;
  length: number;
  masked: string;
}

export interface CacheEntry {
  response: LLMResponse;
  timestamp: number;
  expiresAt: number;
  hitCount: number;
}

export interface CacheConfig {
  maxSize: number;
  ttlMs: number;
  enabled: boolean;
}

export interface ProviderConfig {
  cortex: {
    model: string;
    maxTokens: number;
    temperature: number;
  };
  ollama: {
    endpoint: string;
    model: string;
    maxTokens: number;
    temperature: number;
  };
  claude: {
    apiKey?: string;
    model: string;
    maxTokens: number;
    temperature: number;
  };
  cortexAgent?: {
    model: string;
    timeout: number;
  };
}

// Query Optimization Types
export interface QueryHistoryRecord {
  queryId: string;
  queryText: string;
  queryType: string;
  sessionId?: number;
  userName?: string;
  roleName?: string;
  warehouseName: string;
  warehouseSize: string;
  warehouseType?: string;

  // Timing metrics (all in milliseconds)
  startTime: Date;
  endTime?: Date;
  totalElapsedTime: number;
  executionTime: number;
  compilationTime: number;
  queuedProvisioningTime?: number;
  queuedRepairTime?: number;
  queuedOverloadTime?: number;
  transactionBlockedTime?: number;

  // Data metrics
  bytesScanned: number;
  bytesWritten?: number;
  rowsProduced?: number;
  rowsInserted?: number;
  rowsUpdated?: number;
  rowsDeleted?: number;

  // Performance indicators
  percentageScanFromCache: number;
  bytesSpilledToLocalStorage: number;
  bytesSpilledToRemoteStorage: number;
  partitionsScanned: number;
  partitionsTotal: number;

  // Execution status
  executionStatus: 'SUCCESS' | 'FAIL' | 'INCIDENT' | 'RUNNING';
  errorCode?: string;
  errorMessage?: string;
  queryRetryTime?: number;
  queryRetryCause?: string;

  // Credits
  creditsUsedCloudServices?: number;
}

export interface ObjectAccess {
  objectDomain: 'TABLE' | 'VIEW' | 'STAGE' | 'STREAM' | 'FUNCTION';
  objectName: string;
  objectId?: number;
  columnNames?: string[];
}

export interface ObjectModification {
  objectDomain: string;
  objectName: string;
  columnNames?: string[];
}

export interface AccessHistoryRecord {
  queryId: string;
  queryStartTime: Date;
  userName?: string;
  directObjectsAccessed: ObjectAccess[];
  baseObjectsAccessed: ObjectAccess[];
  objectsModified: ObjectModification[];
  policyName?: string;
}

export interface QueryOptimizationContext {
  queryHistory: QueryHistoryRecord;
  accessHistory?: AccessHistoryRecord;
  source: 'session' | 'account_usage';
  relatedQueries?: QueryHistoryRecord[];
}

export interface QueryOptimizationRequest extends LLMRequest {
  queryId: string;
  queryHistory: QueryHistoryRecord;
  accessHistory?: AccessHistoryRecord;
  includeLineage?: boolean;
  aggressive?: boolean;
}

export interface PerformanceImpact {
  estimatedSpeedupPercent?: number;
  reducedBytesScanned?: number;
  reducedSpillToStorage?: number;
  improvedCacheHit?: number;
  clusteringKeyRecommendations?: string[];
  materializedViewRecommendations?: string[];
  warehouseSizeRecommendation?: string;
}

export interface QueryOptimizationResponse extends LLMResponse {
  optimizedSQL?: string;
  originalSQL?: string;
  performanceImpact?: PerformanceImpact;
  rootCauseAnalysis?: string;
}
