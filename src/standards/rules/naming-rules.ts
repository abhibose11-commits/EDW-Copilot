import { BaseRule } from './base-rule';
import { Violation, ViolationSeverity, ViolationCategory, RuleConfig } from '../types';

/**
 * HW001: Table Prefix Validation
 * Tables must have appropriate prefixes based on their type
 */
export class TablePrefixRule extends BaseRule {
  readonly id = 'HW001';
  readonly name = 'Table Prefix Validation';
  readonly description = 'Tables must have appropriate prefixes (STG_, DIM_, FACT_, LKP_, BRG_, SNAP_)';
  readonly category: ViolationCategory = 'naming';
  readonly defaultSeverity: ViolationSeverity = 'warning';
  readonly autoFixable = false;

  private validPrefixes = ['STG_', 'DIM_', 'FACT_', 'LKP_', 'BRG_', 'SNAP_', 'TMP_', 'VW_'];

  async check(sql: string, config?: RuleConfig): Promise<Violation[]> {
    const violations: Violation[] = [];

    // Match CREATE TABLE statements
    const tablePattern = /CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[\w]+\.)?(?:[\w]+\.)?(\w+)/gi;

    let match: RegExpExecArray | null;
    while ((match = tablePattern.exec(sql)) !== null) {
      const tableName = match[1].toUpperCase();

      // Skip temporary tables
      if (tableName.startsWith('TMP_') || /TEMPORARY/i.test(match[0])) {
        continue;
      }

      const hasValidPrefix = this.validPrefixes.some(prefix =>
        tableName.startsWith(prefix)
      );

      if (!hasValidPrefix) {
        const line = this.findLineNumber(sql.substring(0, match.index), /$/gm);
        violations.push(
          this.createViolation(
            `Table "${tableName}" should have a standard prefix (STG_, DIM_, FACT_, LKP_, BRG_, SNAP_)`,
            { line }
          )
        );
      }
    }

    return violations;
  }
}

/**
 * HW002: Column Naming Convention
 * Columns must use snake_case naming
 */
export class ColumnNamingRule extends BaseRule {
  readonly id = 'HW002';
  readonly name = 'Column Naming Convention';
  readonly description = 'Column names must use snake_case';
  readonly category: ViolationCategory = 'naming';
  readonly defaultSeverity: ViolationSeverity = 'warning';
  readonly autoFixable = true;

  async check(sql: string, config?: RuleConfig): Promise<Violation[]> {
    const violations: Violation[] = [];

    // Match column definitions in CREATE TABLE
    const columnPattern = /^\s*(\w+)\s+(?:VARCHAR|CHAR|NUMBER|INT|INTEGER|BIGINT|FLOAT|DOUBLE|DECIMAL|BOOLEAN|DATE|TIME|TIMESTAMP|VARIANT|OBJECT|ARRAY)/gim;

    const lines = sql.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let match: RegExpExecArray | null;
      const linePattern = new RegExp(columnPattern.source, 'i');

      if ((match = linePattern.exec(line)) !== null) {
        const columnName = match[1];

        // Check for camelCase or PascalCase
        if (/[a-z][A-Z]/.test(columnName)) {
          const snakeCase = this.toSnakeCase(columnName);
          violations.push(
            this.createViolation(
              `Column "${columnName}" should use snake_case naming`,
              {
                line: i + 1,
                fix: snakeCase,
              }
            )
          );
        }

        // Check for leading/trailing underscores
        if (/^_|_$/.test(columnName)) {
          violations.push(
            this.createViolation(
              `Column "${columnName}" should not have leading or trailing underscores`,
              { line: i + 1 }
            )
          );
        }

        // Check for double underscores
        if (/__/.test(columnName)) {
          violations.push(
            this.createViolation(
              `Column "${columnName}" should not have consecutive underscores`,
              { line: i + 1 }
            )
          );
        }
      }
    }

    return violations;
  }

  override async fix(sql: string, violation: Violation): Promise<string> {
    if (violation.fix && violation.line) {
      const lines = sql.split('\n');
      const lineIndex = violation.line - 1;

      // Extract the column name from the violation message
      const match = violation.message.match(/Column "(\w+)"/);
      if (match) {
        lines[lineIndex] = lines[lineIndex].replace(match[1], violation.fix);
      }

      return lines.join('\n');
    }
    return sql;
  }

  private toSnakeCase(str: string): string {
    return str
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
      .toLowerCase();
  }
}

/**
 * HW003: Audit Columns Required
 * Tables must have audit columns
 */
export class AuditColumnsRule extends BaseRule {
  readonly id = 'HW003';
  readonly name = 'Audit Columns Required';
  readonly description = 'Tables must include audit columns (created_at, updated_at, created_by, updated_by)';
  readonly category: ViolationCategory = 'structure';
  readonly defaultSeverity: ViolationSeverity = 'warning';
  readonly autoFixable = true;

  private requiredColumns = [
    'created_at',
    'updated_at',
    'created_by',
    'updated_by',
  ];

  async check(sql: string, config?: RuleConfig): Promise<Violation[]> {
    const violations: Violation[] = [];

    // Only check CREATE TABLE statements
    if (!/CREATE\s+(?:OR\s+REPLACE\s+)?TABLE/i.test(sql)) {
      return violations;
    }

    // Skip temporary tables
    if (/CREATE\s+(?:OR\s+REPLACE\s+)?TEMPORARY\s+TABLE/i.test(sql)) {
      return violations;
    }

    const sqlLower = sql.toLowerCase();
    const missingColumns: string[] = [];

    for (const column of this.requiredColumns) {
      if (!sqlLower.includes(column)) {
        missingColumns.push(column);
      }
    }

    if (missingColumns.length > 0) {
      violations.push(
        this.createViolation(
          `Missing required audit columns: ${missingColumns.join(', ')}`,
          {
            fix: this.generateAuditColumns(missingColumns),
          }
        )
      );
    }

    return violations;
  }

  override async fix(sql: string, violation: Violation): Promise<string> {
    if (!violation.fix) {
      return sql;
    }

    // Find the last column definition before closing parenthesis
    const lastColumnMatch = sql.match(/(\s*\w+\s+\w+[^,)]*)(,?\s*\))/i);
    if (lastColumnMatch) {
      const insertPoint = sql.lastIndexOf(lastColumnMatch[2]);
      return sql.substring(0, insertPoint) + ',\n' + violation.fix + '\n)';
    }

    return sql;
  }

  private generateAuditColumns(columns: string[]): string {
    const definitions: string[] = [];

    for (const col of columns) {
      switch (col) {
        case 'created_at':
          definitions.push('    created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()');
          break;
        case 'updated_at':
          definitions.push('    updated_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()');
          break;
        case 'created_by':
          definitions.push('    created_by VARCHAR(255) DEFAULT CURRENT_USER()');
          break;
        case 'updated_by':
          definitions.push('    updated_by VARCHAR(255) DEFAULT CURRENT_USER()');
          break;
      }
    }

    return definitions.join(',\n');
  }
}

/**
 * HW004: Transaction Handling
 * DML operations should be wrapped in transactions
 */
export class TransactionHandlingRule extends BaseRule {
  readonly id = 'HW004';
  readonly name = 'Transaction Handling';
  readonly description = 'DML operations should be wrapped in transactions with proper error handling';
  readonly category: ViolationCategory = 'best-practice';
  readonly defaultSeverity: ViolationSeverity = 'info';
  readonly autoFixable = false;

  async check(sql: string, config?: RuleConfig): Promise<Violation[]> {
    const violations: Violation[] = [];

    // Check for DML operations
    const hasDML = /\b(INSERT|UPDATE|DELETE|MERGE)\b/i.test(sql);
    const hasBegin = /\bBEGIN\s+TRANSACTION\b/i.test(sql) || /\bBEGIN\b/i.test(sql);
    const hasCommit = /\bCOMMIT\b/i.test(sql);
    const hasRollback = /\bROLLBACK\b/i.test(sql);

    if (hasDML) {
      if (!hasBegin) {
        violations.push(
          this.createViolation(
            'DML operations should be wrapped in a transaction (BEGIN TRANSACTION)',
            { severity: 'info' }
          )
        );
      }

      if (!hasCommit && !hasRollback) {
        violations.push(
          this.createViolation(
            'Transaction should have explicit COMMIT or ROLLBACK',
            { severity: 'info' }
          )
        );
      }
    }

    return violations;
  }
}

/**
 * HW005: Comment Requirements
 * Complex queries should have comments
 */
export class CommentRequirementsRule extends BaseRule {
  readonly id = 'HW005';
  readonly name = 'Comment Requirements';
  readonly description = 'Complex queries and stored procedures should have explanatory comments';
  readonly category: ViolationCategory = 'best-practice';
  readonly defaultSeverity: ViolationSeverity = 'info';
  readonly autoFixable = false;

  async check(sql: string, config?: RuleConfig): Promise<Violation[]> {
    const violations: Violation[] = [];

    // Check stored procedures for header comments
    if (/CREATE\s+(?:OR\s+REPLACE\s+)?PROCEDURE/i.test(sql)) {
      const hasHeaderComment = /\/\*[\s\S]*?\*\/\s*CREATE/i.test(sql) ||
                              /--[^\n]*\n\s*CREATE/i.test(sql);

      if (!hasHeaderComment) {
        violations.push(
          this.createViolation(
            'Stored procedures should have a header comment describing purpose, parameters, and usage',
            { line: 1 }
          )
        );
      }
    }

    // Check complex CTEs for comments
    const ctePattern = /WITH\s+(\w+)\s+AS\s*\(/gi;
    let cteMatch: RegExpExecArray | null;
    const cteMatches: string[] = [];

    while ((cteMatch = ctePattern.exec(sql)) !== null) {
      cteMatches.push(cteMatch[1]);
    }

    if (cteMatches.length >= 3) {
      // Multiple CTEs - should have comments
      const hasComments = /--.*CTE|\/\*.*CTE/i.test(sql);
      if (!hasComments) {
        violations.push(
          this.createViolation(
            'Complex queries with multiple CTEs should have comments explaining each CTE'
          )
        );
      }
    }

    return violations;
  }
}
