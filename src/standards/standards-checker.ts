import { IStandardsChecker, IRule, Violation, RuleConfig, StandardsCheckResult, StandardsSummary } from './types';
import { getAllRules } from './rules';
import { SQLFluffRunner } from './sqlfluff-runner';
import { configManager } from '../utils/config';
import { logger } from '../utils/logger';

export class StandardsChecker implements IStandardsChecker {
  private rules: Map<string, IRule> = new Map();
  private ruleConfigs: Map<string, RuleConfig> = new Map();
  private sqlfluffRunner: SQLFluffRunner;
  private sqlfluffAvailable: boolean | null = null;

  constructor() {
    // Initialize Honeywell rules
    for (const rule of getAllRules()) {
      this.rules.set(rule.id, rule);
      this.ruleConfigs.set(rule.id, {
        enabled: true,
        severity: rule.defaultSeverity,
      });
    }

    // Initialize SQLFluff runner
    this.sqlfluffRunner = new SQLFluffRunner();
  }

  // Alias for check - takes filename for context but currently unused
  async checkSQL(sql: string, _fileName?: string): Promise<Violation[]> {
    return this.check(sql);
  }

  async check(sql: string): Promise<Violation[]> {
    const violations: Violation[] = [];

    // Run Honeywell rules
    const honeywellViolations = await this.runHoneywellRules(sql);
    violations.push(...honeywellViolations);

    // Run SQLFluff if available
    try {
      if (this.sqlfluffAvailable === null) {
        this.sqlfluffAvailable = await this.sqlfluffRunner.isAvailable();
      }

      if (this.sqlfluffAvailable) {
        const sqlfluffViolations = await this.sqlfluffRunner.lint(sql);
        violations.push(...sqlfluffViolations);
      }
    } catch (error) {
      logger.warn('SQLFluff check failed', error);
    }

    // Sort by line number
    violations.sort((a, b) => (a.line || 0) - (b.line || 0));

    return violations;
  }

  async checkWithSummary(sql: string): Promise<StandardsCheckResult> {
    const violations = await this.check(sql);
    const summary = this.generateSummary(violations);

    return {
      violations,
      summary,
      passed: violations.filter(v => v.severity === 'error').length === 0,
    };
  }

  private async runHoneywellRules(sql: string): Promise<Violation[]> {
    const violations: Violation[] = [];

    for (const [id, rule] of this.rules) {
      const config = this.ruleConfigs.get(id);
      if (!config?.enabled) {
        continue;
      }

      try {
        const ruleViolations = await rule.check(sql, config);
        violations.push(...ruleViolations);
      } catch (error) {
        logger.error(`Rule ${id} failed`, error);
      }
    }

    return violations;
  }

  private generateSummary(violations: Violation[]): StandardsSummary {
    const byCategory: Record<string, number> = {};
    const bySeverity: Record<string, number> = {};
    const byRule: Record<string, number> = {};
    let fixableCount = 0;

    for (const v of violations) {
      // By category
      byCategory[v.category] = (byCategory[v.category] || 0) + 1;

      // By severity
      bySeverity[v.severity] = (bySeverity[v.severity] || 0) + 1;

      // By rule
      byRule[v.rule] = (byRule[v.rule] || 0) + 1;

      // Count fixable
      if (v.fix) {
        fixableCount++;
      }
    }

    return {
      totalViolations: violations.length,
      byCategory: byCategory as Record<string, number>,
      bySeverity: bySeverity as Record<string, number>,
      byRule,
      fixableCount,
    };
  }

  async format(sql: string): Promise<string> {
    const config = configManager.getFormattingConfig();

    if (!config.enabled) {
      return sql;
    }

    try {
      if (this.sqlfluffAvailable === null) {
        this.sqlfluffAvailable = await this.sqlfluffRunner.isAvailable();
      }

      if (this.sqlfluffAvailable) {
        const result = await this.sqlfluffRunner.format(sql);
        return result.formatted;
      }
    } catch (error) {
      logger.warn('SQLFluff format failed, returning original', error);
    }

    return sql;
  }

  async fixViolation(sql: string, violation: Violation): Promise<string> {
    const rule = this.rules.get(violation.rule);

    if (rule?.fix && violation.fix) {
      return rule.fix(sql, violation);
    }

    return sql;
  }

  async fixAllViolations(sql: string, violations: Violation[]): Promise<string> {
    let result = sql;

    // Sort violations by line number in reverse order
    // (to avoid line number shifts when applying fixes)
    const sortedViolations = [...violations]
      .filter(v => v.fix)
      .sort((a, b) => (b.line || 0) - (a.line || 0));

    for (const violation of sortedViolations) {
      result = await this.fixViolation(result, violation);
    }

    return result;
  }

  getEnabledRules(): IRule[] {
    return Array.from(this.rules.values()).filter(
      rule => this.ruleConfigs.get(rule.id)?.enabled
    );
  }

  setRuleConfig(ruleId: string, config: RuleConfig): void {
    this.ruleConfigs.set(ruleId, config);
  }

  getRuleConfig(ruleId: string): RuleConfig | undefined {
    return this.ruleConfigs.get(ruleId);
  }

  enableRule(ruleId: string): void {
    const config = this.ruleConfigs.get(ruleId);
    if (config) {
      config.enabled = true;
    }
  }

  disableRule(ruleId: string): void {
    const config = this.ruleConfigs.get(ruleId);
    if (config) {
      config.enabled = false;
    }
  }

  getRule(ruleId: string): IRule | undefined {
    return this.rules.get(ruleId);
  }

  getAllRules(): IRule[] {
    return Array.from(this.rules.values());
  }

  async isSQLFluffAvailable(): Promise<boolean> {
    if (this.sqlfluffAvailable === null) {
      this.sqlfluffAvailable = await this.sqlfluffRunner.isAvailable();
    }
    return this.sqlfluffAvailable;
  }
}
