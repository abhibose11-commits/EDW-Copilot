export interface AnalysisResult {
  queryType: QueryType;
  complexity: ComplexityScore;
  issues: QueryIssue[];
  suggestions: Optimization[];
  dependencies: DependencyNode[];
  metrics: QueryMetrics;
}

export type QueryType =
  | 'SELECT'
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'MERGE'
  | 'CREATE'
  | 'ALTER'
  | 'DROP'
  | 'TRUNCATE'
  | 'PROCEDURE'
  | 'FUNCTION'
  | 'CTE'
  | 'UNKNOWN';

export interface ComplexityScore {
  overall: number; // 1-10
  factors: ComplexityFactors;
  category: 'simple' | 'moderate' | 'complex' | 'very-complex';
}

export interface ComplexityFactors {
  joins: number;
  subqueries: number;
  ctes: number;
  aggregations: number;
  windowFunctions: number;
  unions: number;
  nestedDepth: number;
  tableCount: number;
  conditionCount: number;
}

export interface QueryIssue {
  type: IssueType;
  severity: IssueSeverity;
  message: string;
  description: string;
  location?: TextRange;
  suggestion?: string;
  ruleId?: string;
}

export type IssueType =
  | 'performance'
  | 'security'
  | 'correctness'
  | 'maintainability'
  | 'style';

export type IssueSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';

export interface TextRange {
  startLine: number;
  endLine: number;
  startColumn?: number;
  endColumn?: number;
}

export interface Optimization {
  id: string;
  type: OptimizationType;
  description: string;
  impact: OptimizationImpact;
  implementation: string;
  before?: string;
  after?: string;
  location?: TextRange;
}

export type OptimizationType =
  | 'index'
  | 'clustering'
  | 'join-order'
  | 'filter-pushdown'
  | 'materialization'
  | 'partition-pruning'
  | 'predicate-optimization'
  | 'subquery-elimination'
  | 'cte-optimization'
  | 'aggregation-pushdown';

export type OptimizationImpact = 'low' | 'medium' | 'high' | 'critical';

export interface DependencyNode {
  name: string;
  type: DependencyType;
  alias?: string;
  dependsOn: string[];
  usedBy: string[];
  columns?: string[];
  location?: TextRange;
}

export type DependencyType = 'table' | 'cte' | 'view' | 'function' | 'subquery' | 'external';

export interface QueryMetrics {
  lineCount: number;
  statementCount: number;
  tableCount: number;
  joinCount: number;
  subqueryCount: number;
  cteCount: number;
  estimatedCost?: number;
  estimatedRows?: number;
}

export interface IQueryAnalyzer {
  analyze(sql: string): Promise<AnalysisResult>;
  getQueryType(sql: string): QueryType;
  calculateComplexity(sql: string): ComplexityScore;
  extractDependencies(sql: string): DependencyNode[];
  getMetrics(sql: string): QueryMetrics;
}

export interface IOptimizationEngine {
  generateOptimizations(sql: string, analysis: AnalysisResult): Promise<Optimization[]>;
  applyOptimization(sql: string, optimization: Optimization): string;
  validateOptimization(original: string, optimized: string): Promise<boolean>;
}

export interface ParsedSQL {
  statements: SQLStatement[];
  ctes: CTEDefinition[];
  errors: ParseError[];
}

export interface SQLStatement {
  type: QueryType;
  text: string;
  location: TextRange;
  tables: TableReference[];
  columns: ColumnReference[];
}

export interface CTEDefinition {
  name: string;
  text: string;
  location: TextRange;
  recursive: boolean;
  columns?: string[];
}

export interface TableReference {
  name: string;
  alias?: string;
  schema?: string;
  database?: string;
  location: TextRange;
}

export interface ColumnReference {
  name: string;
  table?: string;
  alias?: string;
  location: TextRange;
}

export interface ParseError {
  message: string;
  location: TextRange;
  severity: 'error' | 'warning';
}
