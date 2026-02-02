import { IRule, Violation, ViolationSeverity, ViolationCategory, RuleConfig } from '../types';

export abstract class BaseRule implements IRule {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly description: string;
  abstract readonly category: ViolationCategory;
  abstract readonly defaultSeverity: ViolationSeverity;
  abstract readonly autoFixable: boolean;

  abstract check(sql: string, config?: RuleConfig): Promise<Violation[]>;

  async fix?(sql: string, violation: Violation): Promise<string>;

  protected createViolation(
    message: string,
    options?: {
      line?: number;
      column?: number;
      endLine?: number;
      endColumn?: number;
      fix?: string;
      severity?: ViolationSeverity;
    }
  ): Violation {
    return {
      rule: this.id,
      ruleName: this.name,
      message,
      severity: options?.severity || this.defaultSeverity,
      line: options?.line,
      column: options?.column,
      endLine: options?.endLine,
      endColumn: options?.endColumn,
      fix: options?.fix,
      source: 'honeywell',
      category: this.category,
    };
  }

  protected findLineNumber(sql: string, pattern: RegExp): number | undefined {
    const lines = sql.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (pattern.test(lines[i])) {
        return i + 1;
      }
    }
    return undefined;
  }

  protected findAllOccurrences(sql: string, pattern: RegExp): Array<{ line: number; match: string }> {
    const occurrences: Array<{ line: number; match: string }> = [];
    const lines = sql.split('\n');

    for (let i = 0; i < lines.length; i++) {
      let match: RegExpExecArray | null;
      const linePattern = new RegExp(pattern.source, pattern.flags);

      while ((match = linePattern.exec(lines[i])) !== null) {
        occurrences.push({ line: i + 1, match: match[0] });
      }
    }

    return occurrences;
  }
}
