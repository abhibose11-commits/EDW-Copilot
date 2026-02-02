export interface Violation {
  rule: string;
  ruleName: string;
  message: string;
  severity: ViolationSeverity;
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  fix?: string;
  source: ViolationSource;
  category: ViolationCategory;
}

export type ViolationSeverity = 'info' | 'warning' | 'error';

export type ViolationSource = 'honeywell' | 'sqlfluff' | 'custom';

export type ViolationCategory =
  | 'naming'
  | 'structure'
  | 'formatting'
  | 'best-practice'
  | 'security'
  | 'performance';

export interface RuleConfig {
  enabled: boolean;
  severity: ViolationSeverity;
  options?: Record<string, unknown>;
}

export interface IRule {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: ViolationCategory;
  readonly defaultSeverity: ViolationSeverity;
  readonly autoFixable: boolean;

  check(sql: string, config?: RuleConfig): Promise<Violation[]>;
  fix?(sql: string, violation: Violation): Promise<string>;
}

export interface IStandardsChecker {
  check(sql: string): Promise<Violation[]>;
  format(sql: string): Promise<string>;
  getEnabledRules(): IRule[];
  setRuleConfig(ruleId: string, config: RuleConfig): void;
  getRuleConfig(ruleId: string): RuleConfig | undefined;
}

export enum HoneywellRule {
  HW001 = 'HW001', // Table prefix validation
  HW002 = 'HW002', // Column naming (snake_case)
  HW003 = 'HW003', // Audit columns required
  HW004 = 'HW004', // Transaction handling
  HW005 = 'HW005', // Comment requirements
  HW006 = 'HW006', // Primary key constraints
  HW007 = 'HW007', // Foreign key naming
  HW008 = 'HW008', // Index naming conventions
  HW009 = 'HW009', // Stored procedure naming
  HW010 = 'HW010', // View naming conventions
}

export interface HoneywellRuleDefinition {
  id: HoneywellRule;
  name: string;
  description: string;
  pattern?: RegExp;
  validate: (sql: string) => Violation[];
  fix?: (sql: string, violation: Violation) => string;
}

export interface SQLFluffConfig {
  dialect: string;
  templater?: string;
  rules?: Record<string, unknown>;
  excludeRules?: string[];
  maxLineLength?: number;
  indentation?: {
    tabSpaceSize: number;
    indentUnit: string;
  };
}

export interface SQLFluffResult {
  violations: SQLFluffViolation[];
  statistics: SQLFluffStatistics;
}

export interface SQLFluffViolation {
  code: string;
  description: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  fix?: SQLFluffFix;
}

export interface SQLFluffFix {
  type: 'replace' | 'delete' | 'insert';
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  replacement?: string;
}

export interface SQLFluffStatistics {
  totalFiles: number;
  cleanFiles: number;
  filesWithViolations: number;
  totalViolations: number;
  fixableViolations: number;
}

export interface StandardsCheckResult {
  violations: Violation[];
  summary: StandardsSummary;
  passed: boolean;
}

export interface StandardsSummary {
  totalViolations: number;
  byCategory: Record<ViolationCategory, number>;
  bySeverity: Record<ViolationSeverity, number>;
  byRule: Record<string, number>;
  fixableCount: number;
}

export interface FormatResult {
  formatted: string;
  changed: boolean;
  changeCount: number;
}

export interface NamingConvention {
  pattern: RegExp;
  description: string;
  examples: string[];
  counterExamples: string[];
}

export interface TableNamingRules {
  prefixes: {
    staging: string[];
    dimension: string[];
    fact: string[];
    lookup: string[];
    bridge: string[];
    snapshot: string[];
  };
  requirePrefix: boolean;
  allowedPattern: RegExp;
}

export interface ColumnNamingRules {
  caseStyle: 'snake_case' | 'camelCase' | 'PascalCase';
  allowedPrefixes: string[];
  reservedWords: string[];
  maxLength: number;
}
