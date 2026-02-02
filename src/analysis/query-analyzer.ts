import {
  AnalysisResult,
  QueryType,
  ComplexityScore,
  ComplexityFactors,
  QueryIssue,
  Optimization,
  DependencyNode,
  QueryMetrics,
  IQueryAnalyzer,
} from './types';
import { logger } from '../utils/logger';

export class QueryAnalyzer implements IQueryAnalyzer {
  async analyze(sql: string): Promise<AnalysisResult> {
    const queryType = this.getQueryType(sql);
    const complexity = this.calculateComplexity(sql);
    const dependencies = this.extractDependencies(sql);
    const metrics = this.getMetrics(sql);
    const issues = this.detectIssues(sql, queryType, complexity);
    const suggestions = this.generateSuggestions(sql, issues, complexity);

    return {
      queryType,
      complexity,
      issues,
      suggestions,
      dependencies,
      metrics,
    };
  }

  getQueryType(sql: string): QueryType {
    const trimmed = sql.trim().toUpperCase();

    if (trimmed.startsWith('WITH ')) {
      return 'CTE';
    }
    if (trimmed.startsWith('SELECT')) {
      return 'SELECT';
    }
    if (trimmed.startsWith('INSERT')) {
      return 'INSERT';
    }
    if (trimmed.startsWith('UPDATE')) {
      return 'UPDATE';
    }
    if (trimmed.startsWith('DELETE')) {
      return 'DELETE';
    }
    if (trimmed.startsWith('MERGE')) {
      return 'MERGE';
    }
    if (trimmed.startsWith('CREATE')) {
      return 'CREATE';
    }
    if (trimmed.startsWith('ALTER')) {
      return 'ALTER';
    }
    if (trimmed.startsWith('DROP')) {
      return 'DROP';
    }
    if (trimmed.startsWith('TRUNCATE')) {
      return 'TRUNCATE';
    }

    return 'UNKNOWN';
  }

  calculateComplexity(sql: string): ComplexityScore {
    const factors = this.countComplexityFactors(sql);

    // Calculate overall score (1-10)
    let overall = 1;

    // Join complexity (each join adds 0.5-1.5 based on type)
    overall += Math.min(factors.joins * 0.8, 3);

    // Subquery complexity
    overall += Math.min(factors.subqueries * 1.2, 2);

    // CTE complexity
    overall += Math.min(factors.ctes * 0.5, 1.5);

    // Aggregation complexity
    overall += Math.min(factors.aggregations * 0.3, 1);

    // Window function complexity
    overall += Math.min(factors.windowFunctions * 0.8, 2);

    // Nesting depth
    overall += Math.min(factors.nestedDepth * 0.3, 1);

    // Union complexity
    overall += Math.min(factors.unions * 0.5, 1);

    // Cap at 10
    overall = Math.min(Math.round(overall * 10) / 10, 10);

    // Determine category
    let category: 'simple' | 'moderate' | 'complex' | 'very-complex';
    if (overall <= 2) {
      category = 'simple';
    } else if (overall <= 4) {
      category = 'moderate';
    } else if (overall <= 7) {
      category = 'complex';
    } else {
      category = 'very-complex';
    }

    return { overall, factors, category };
  }

  private countComplexityFactors(sql: string): ComplexityFactors {
    const upper = sql.toUpperCase();

    // Count joins
    const joinPattern = /\b(INNER|LEFT|RIGHT|FULL|CROSS|NATURAL)?\s*JOIN\b/gi;
    const joins = (sql.match(joinPattern) || []).length;

    // Count subqueries (SELECT inside parentheses)
    const subqueryPattern = /\(\s*SELECT\b/gi;
    const subqueries = (sql.match(subqueryPattern) || []).length;

    // Count CTEs
    const ctePattern = /\bWITH\s+\w+\s+AS\s*\(/gi;
    const withMatches = (sql.match(ctePattern) || []).length;
    const additionalCtes = (sql.match(/,\s*\w+\s+AS\s*\(/gi) || []).length;
    const ctes = withMatches + additionalCtes;

    // Count aggregations
    const aggPattern = /\b(COUNT|SUM|AVG|MIN|MAX|LISTAGG|ARRAY_AGG|MEDIAN|MODE)\s*\(/gi;
    const aggregations = (sql.match(aggPattern) || []).length;

    // Count window functions
    const windowPattern = /\bOVER\s*\(/gi;
    const windowFunctions = (sql.match(windowPattern) || []).length;

    // Count UNION/EXCEPT/INTERSECT
    const unionPattern = /\b(UNION|EXCEPT|INTERSECT)\b/gi;
    const unions = (sql.match(unionPattern) || []).length;

    // Calculate nesting depth
    const nestedDepth = this.calculateNestingDepth(sql);

    // Count tables
    const fromPattern = /\bFROM\s+(\w+)/gi;
    const tableCount = (sql.match(fromPattern) || []).length;

    // Count conditions
    const condPattern = /\b(WHERE|AND|OR|HAVING)\b/gi;
    const conditionCount = (sql.match(condPattern) || []).length;

    return {
      joins,
      subqueries,
      ctes,
      aggregations,
      windowFunctions,
      unions,
      nestedDepth,
      tableCount,
      conditionCount,
    };
  }

  private calculateNestingDepth(sql: string): number {
    let maxDepth = 0;
    let currentDepth = 0;

    for (const char of sql) {
      if (char === '(') {
        currentDepth++;
        maxDepth = Math.max(maxDepth, currentDepth);
      } else if (char === ')') {
        currentDepth--;
      }
    }

    return maxDepth;
  }

  extractDependencies(sql: string): DependencyNode[] {
    const dependencies: DependencyNode[] = [];
    const tablePattern = /\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:(\w+)\.)?(?:(\w+)\.)?(\w+)(?:\s+(?:AS\s+)?(\w+))?/gi;

    let match: RegExpExecArray | null;
    while ((match = tablePattern.exec(sql)) !== null) {
      const database = match[1];
      const schema = match[2];
      const tableName = match[3];
      const alias = match[4];

      if (tableName && !this.isKeyword(tableName)) {
        dependencies.push({
          name: tableName,
          type: 'table',
          alias,
          dependsOn: [],
          usedBy: [],
        });
      }
    }

    // Extract CTE names
    const ctePattern = /\bWITH\s+(\w+)\s+AS\b/gi;
    while ((match = ctePattern.exec(sql)) !== null) {
      dependencies.push({
        name: match[1],
        type: 'cte',
        dependsOn: [],
        usedBy: [],
      });
    }

    // Additional CTEs
    const additionalCtePattern = /,\s*(\w+)\s+AS\s*\(/gi;
    while ((match = additionalCtePattern.exec(sql)) !== null) {
      dependencies.push({
        name: match[1],
        type: 'cte',
        dependsOn: [],
        usedBy: [],
      });
    }

    return this.deduplicateDependencies(dependencies);
  }

  private isKeyword(word: string): boolean {
    const keywords = new Set([
      'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER',
      'FULL', 'CROSS', 'ON', 'AND', 'OR', 'NOT', 'IN', 'EXISTS', 'BETWEEN',
      'LIKE', 'IS', 'NULL', 'TRUE', 'FALSE', 'AS', 'ORDER', 'BY', 'GROUP',
      'HAVING', 'LIMIT', 'OFFSET', 'UNION', 'EXCEPT', 'INTERSECT', 'ALL',
      'DISTINCT', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'CAST', 'TABLE',
    ]);
    return keywords.has(word.toUpperCase());
  }

  private deduplicateDependencies(deps: DependencyNode[]): DependencyNode[] {
    const seen = new Map<string, DependencyNode>();
    for (const dep of deps) {
      if (!seen.has(dep.name.toLowerCase())) {
        seen.set(dep.name.toLowerCase(), dep);
      }
    }
    return Array.from(seen.values());
  }

  getMetrics(sql: string): QueryMetrics {
    const lines = sql.split('\n');
    const factors = this.countComplexityFactors(sql);

    // Count statements (by semicolons)
    const statementCount = (sql.match(/;/g) || []).length || 1;

    return {
      lineCount: lines.length,
      statementCount,
      tableCount: factors.tableCount,
      joinCount: factors.joins,
      subqueryCount: factors.subqueries,
      cteCount: factors.ctes,
    };
  }

  private detectIssues(
    sql: string,
    queryType: QueryType,
    complexity: ComplexityScore
  ): QueryIssue[] {
    const issues: QueryIssue[] = [];

    // SELECT * detection
    if (/\bSELECT\s+\*/i.test(sql)) {
      issues.push({
        type: 'performance',
        severity: 'medium',
        message: 'Avoid SELECT * - specify needed columns explicitly',
        description: 'SELECT * retrieves all columns which can impact performance and make code harder to maintain.',
        suggestion: 'Replace SELECT * with specific column names',
      });
    }

    // Missing WHERE clause on UPDATE/DELETE
    if ((queryType === 'UPDATE' || queryType === 'DELETE') && !/\bWHERE\b/i.test(sql)) {
      issues.push({
        type: 'correctness',
        severity: 'critical',
        message: `${queryType} without WHERE clause`,
        description: `This ${queryType} statement will affect all rows in the table.`,
        suggestion: 'Add a WHERE clause to limit affected rows',
      });
    }

    // Cartesian join detection
    if (/\bFROM\s+\w+\s*,\s*\w+/i.test(sql) && !/\bWHERE\b/i.test(sql)) {
      issues.push({
        type: 'performance',
        severity: 'high',
        message: 'Potential Cartesian join detected',
        description: 'Multiple tables in FROM clause without JOIN or WHERE clause can cause Cartesian product.',
        suggestion: 'Use explicit JOIN syntax with proper join conditions',
      });
    }

    // Functions on indexed columns in WHERE
    const funcInWhere = sql.match(/WHERE[^;]*?(UPPER|LOWER|TRIM|SUBSTR|TO_CHAR|DATE_TRUNC)\s*\([^)]*\)/i);
    if (funcInWhere) {
      issues.push({
        type: 'performance',
        severity: 'medium',
        message: 'Function applied to column in WHERE clause',
        description: 'Applying functions to columns in WHERE clauses can prevent index usage.',
        suggestion: 'Consider using functional indexes or restructuring the query',
      });
    }

    // DISTINCT with ORDER BY all columns
    if (/\bDISTINCT\b/i.test(sql) && /\bORDER\s+BY\b/i.test(sql)) {
      issues.push({
        type: 'performance',
        severity: 'low',
        message: 'DISTINCT with ORDER BY may be inefficient',
        description: 'DISTINCT followed by ORDER BY can be expensive. Consider if both are necessary.',
        suggestion: 'Review if DISTINCT is needed or if query can be restructured',
      });
    }

    // High complexity warning
    if (complexity.category === 'very-complex') {
      issues.push({
        type: 'maintainability',
        severity: 'medium',
        message: 'Query has very high complexity',
        description: `Complexity score: ${complexity.overall}/10. Consider breaking into smaller parts.`,
        suggestion: 'Use CTEs or temporary tables to simplify logic',
      });
    }

    // OR in WHERE with different columns (index bypass)
    if (/WHERE[^;]*?\b\w+\s*=\s*[^;]*?\bOR\b[^;]*?\b\w+\s*=/i.test(sql)) {
      issues.push({
        type: 'performance',
        severity: 'low',
        message: 'OR conditions on different columns may bypass indexes',
        description: 'OR conditions across different columns can prevent optimal index usage.',
        suggestion: 'Consider using UNION instead of OR for better performance',
      });
    }

    return issues;
  }

  private generateSuggestions(
    sql: string,
    issues: QueryIssue[],
    complexity: ComplexityScore
  ): Optimization[] {
    const suggestions: Optimization[] = [];

    // Suggest clustering key for large table operations
    if (complexity.factors.tableCount > 0 && complexity.factors.joins > 2) {
      suggestions.push({
        id: 'opt-clustering',
        type: 'clustering',
        description: 'Consider adding clustering keys to frequently joined tables',
        impact: 'high',
        implementation: 'ALTER TABLE table_name CLUSTER BY (join_column);',
      });
    }

    // Suggest materialized view for complex aggregations
    if (complexity.factors.aggregations > 3 || complexity.factors.windowFunctions > 2) {
      suggestions.push({
        id: 'opt-materialize',
        type: 'materialization',
        description: 'Consider materializing frequently-used aggregations',
        impact: 'high',
        implementation: 'CREATE MATERIALIZED VIEW mv_name AS (SELECT ...);',
      });
    }

    // Suggest filter pushdown
    if (complexity.factors.subqueries > 0) {
      suggestions.push({
        id: 'opt-filter-pushdown',
        type: 'filter-pushdown',
        description: 'Push filters into subqueries to reduce data earlier',
        impact: 'medium',
        implementation: 'Move WHERE conditions into subqueries where applicable',
      });
    }

    return suggestions;
  }
}
