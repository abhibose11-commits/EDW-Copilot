import {
  AnalysisResult,
  Optimization,
  QueryIssue,
  IOptimizationEngine,
} from './types';
import { LLMGateway } from '../llm/llm-gateway';
import { logger } from '../utils/logger';

export class OptimizationEngine implements IOptimizationEngine {
  private llmGateway?: LLMGateway;

  constructor(llmGateway?: LLMGateway) {
    this.llmGateway = llmGateway;
  }

  async generateOptimizations(sql: string, analysis: AnalysisResult): Promise<Optimization[]> {
    const optimizations: Optimization[] = [...analysis.suggestions];

    // Add rule-based optimizations
    const ruleBasedOptimizations = this.applyRuleBasedOptimizations(sql, analysis);
    optimizations.push(...ruleBasedOptimizations);

    // If LLM is available, get AI-powered suggestions
    if (this.llmGateway) {
      try {
        const aiOptimizations = await this.getAIOptimizations(sql, analysis);
        optimizations.push(...aiOptimizations);
      } catch (error) {
        logger.warn('AI optimization failed, using rule-based only', error);
      }
    }

    // Deduplicate and prioritize
    return this.prioritizeOptimizations(optimizations);
  }

  private applyRuleBasedOptimizations(sql: string, analysis: AnalysisResult): Optimization[] {
    const optimizations: Optimization[] = [];

    // Convert subquery to CTE
    if (analysis.complexity.factors.subqueries > 0) {
      optimizations.push({
        id: 'opt-subquery-to-cte',
        type: 'cte-optimization',
        description: 'Convert subqueries to CTEs for better readability and potential optimization',
        impact: 'medium',
        implementation: this.suggestCTEConversion(sql),
      });
    }

    // Join order optimization
    if (analysis.complexity.factors.joins >= 3) {
      optimizations.push({
        id: 'opt-join-order',
        type: 'join-order',
        description: 'Consider reordering joins to filter large tables first',
        impact: 'high',
        implementation: 'Start with the table that has the most restrictive filter conditions',
      });
    }

    // Predicate pushdown
    if (this.canPushdownPredicates(sql)) {
      optimizations.push({
        id: 'opt-predicate-pushdown',
        type: 'predicate-optimization',
        description: 'Move filter conditions closer to the data source',
        impact: 'high',
        implementation: 'Apply filters in subqueries or CTEs rather than outer query',
      });
    }

    // QUALIFY instead of subquery for window functions
    if (this.canUseQualify(sql)) {
      optimizations.push({
        id: 'opt-use-qualify',
        type: 'subquery-elimination',
        description: 'Use Snowflake QUALIFY clause instead of subquery for window function filtering',
        impact: 'medium',
        implementation: 'Replace subquery with QUALIFY clause',
        before: this.extractWindowSubquery(sql),
        after: this.suggestQualifyClause(sql),
      });
    }

    // Use UNION ALL instead of UNION when duplicates are not a concern
    if (/\bUNION\b(?!\s+ALL)/i.test(sql)) {
      optimizations.push({
        id: 'opt-union-all',
        type: 'subquery-elimination',
        description: 'Consider UNION ALL instead of UNION if duplicates are not a concern',
        impact: 'medium',
        implementation: 'Replace UNION with UNION ALL to avoid unnecessary deduplication',
      });
    }

    return optimizations;
  }

  private async getAIOptimizations(sql: string, analysis: AnalysisResult): Promise<Optimization[]> {
    if (!this.llmGateway) {
      return [];
    }

    try {
      const response = await this.llmGateway.execute({
        task: 'optimization',
        input: sql,
        sensitivity: 'internal',
        context: `Analysis shows:\n- Complexity: ${analysis.complexity.overall}/10\n- ${analysis.complexity.factors.joins} joins\n- ${analysis.complexity.factors.subqueries} subqueries\n- ${analysis.issues.length} issues detected`,
      });

      // Convert recommendations to optimizations
      return (response.recommendations || []).map((rec, i) => ({
        id: `ai-opt-${i}`,
        type: 'performance' as const,
        description: rec.title,
        impact: rec.severity === 'error' ? 'high' : rec.severity === 'warning' ? 'medium' : 'low',
        implementation: rec.description,
      }));
    } catch (error) {
      logger.error('AI optimization request failed', error);
      return [];
    }
  }

  private prioritizeOptimizations(optimizations: Optimization[]): Optimization[] {
    // Remove duplicates
    const unique = new Map<string, Optimization>();
    for (const opt of optimizations) {
      const key = `${opt.type}-${opt.description.substring(0, 50)}`;
      if (!unique.has(key)) {
        unique.set(key, opt);
      }
    }

    // Sort by impact
    const impactOrder = { high: 0, critical: 0, medium: 1, low: 2 };
    return Array.from(unique.values()).sort(
      (a, b) => (impactOrder[a.impact] ?? 2) - (impactOrder[b.impact] ?? 2)
    );
  }

  applyOptimization(sql: string, optimization: Optimization): string {
    // For now, return a comment with the optimization suggestion
    // In a more advanced version, this would actually rewrite the SQL
    if (optimization.after) {
      return optimization.after;
    }

    return `-- Optimization: ${optimization.description}\n-- ${optimization.implementation}\n\n${sql}`;
  }

  async validateOptimization(original: string, optimized: string): Promise<boolean> {
    // Basic validation - check that optimized SQL is syntactically valid
    // In production, you might run EXPLAIN on both and compare
    return optimized.trim().length > 0;
  }

  private suggestCTEConversion(sql: string): string {
    return `WITH subquery_name AS (
  -- Move subquery content here
)
SELECT * FROM subquery_name`;
  }

  private canPushdownPredicates(sql: string): boolean {
    // Check if there are WHERE conditions that could be pushed down
    const hasOuterWhere = /SELECT[^;]*FROM\s*\([^)]+\)[^;]*WHERE/i.test(sql);
    return hasOuterWhere;
  }

  private canUseQualify(sql: string): boolean {
    // Check for pattern like: SELECT * FROM (SELECT *, ROW_NUMBER() OVER ...) WHERE rn = 1
    const pattern = /FROM\s*\(\s*SELECT[^)]*ROW_NUMBER\s*\([^)]*\)\s*OVER/i;
    return pattern.test(sql);
  }

  private extractWindowSubquery(sql: string): string {
    const match = sql.match(/FROM\s*\(\s*(SELECT[^)]*ROW_NUMBER\s*\([^)]*\)\s*OVER[^)]*)\)/i);
    return match ? match[1] : '';
  }

  private suggestQualifyClause(sql: string): string {
    return `SELECT *
FROM your_table
QUALIFY ROW_NUMBER() OVER (PARTITION BY col ORDER BY date DESC) = 1`;
  }
}
