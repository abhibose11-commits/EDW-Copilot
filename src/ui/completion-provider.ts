import * as vscode from 'vscode';
import { ConnectionManager } from '../connection/connection-manager';
import { SQLSnippet } from './types';

export class SQLCompletionProvider implements vscode.CompletionItemProvider {
  private connectionManager: ConnectionManager;
  private snippets: SQLSnippet[];

  constructor(connectionManager: ConnectionManager) {
    this.connectionManager = connectionManager;
    this.snippets = this.getSnippets();
  }

  async provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
    context: vscode.CompletionContext
  ): Promise<vscode.CompletionItem[]> {
    const items: vscode.CompletionItem[] = [];

    // Add snippets
    items.push(...this.getSnippetCompletions());

    // Add Snowflake keywords
    items.push(...this.getKeywordCompletions());

    // Add Snowflake functions
    items.push(...this.getFunctionCompletions());

    return items;
  }

  private getSnippetCompletions(): vscode.CompletionItem[] {
    return this.snippets.map(snippet => {
      const item = new vscode.CompletionItem(
        snippet.label,
        vscode.CompletionItemKind.Snippet
      );
      item.insertText = new vscode.SnippetString(snippet.insertText);
      item.documentation = new vscode.MarkdownString(snippet.documentation);
      item.detail = snippet.detail;
      item.sortText = snippet.sortText || snippet.label;
      return item;
    });
  }

  private getKeywordCompletions(): vscode.CompletionItem[] {
    const keywords = [
      'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN',
      'FULL OUTER JOIN', 'CROSS JOIN', 'ON', 'AND', 'OR', 'NOT', 'IN', 'EXISTS',
      'BETWEEN', 'LIKE', 'IS NULL', 'IS NOT NULL', 'ORDER BY', 'GROUP BY', 'HAVING',
      'LIMIT', 'OFFSET', 'UNION', 'UNION ALL', 'EXCEPT', 'INTERSECT', 'WITH',
      'AS', 'DISTINCT', 'ALL', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
      'CREATE', 'ALTER', 'DROP', 'INSERT', 'UPDATE', 'DELETE', 'MERGE',
      'TABLE', 'VIEW', 'PROCEDURE', 'FUNCTION', 'INDEX', 'SCHEMA', 'DATABASE',
      'GRANT', 'REVOKE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'TRANSACTION',
      'QUALIFY', 'PIVOT', 'UNPIVOT', 'SAMPLE', 'TABLESAMPLE', 'LATERAL', 'FLATTEN',
      'CLUSTER BY', 'PARTITION BY', 'OVER', 'WINDOW', 'ROWS', 'RANGE',
      'PRECEDING', 'FOLLOWING', 'UNBOUNDED', 'CURRENT ROW',
    ];

    return keywords.map(kw => {
      const item = new vscode.CompletionItem(kw, vscode.CompletionItemKind.Keyword);
      item.detail = 'Snowflake SQL keyword';
      return item;
    });
  }

  private getFunctionCompletions(): vscode.CompletionItem[] {
    const functions = [
      // Aggregate
      { name: 'COUNT', sig: 'COUNT(expr)', desc: 'Count of rows' },
      { name: 'SUM', sig: 'SUM(expr)', desc: 'Sum of values' },
      { name: 'AVG', sig: 'AVG(expr)', desc: 'Average of values' },
      { name: 'MIN', sig: 'MIN(expr)', desc: 'Minimum value' },
      { name: 'MAX', sig: 'MAX(expr)', desc: 'Maximum value' },
      { name: 'LISTAGG', sig: 'LISTAGG(expr, delimiter)', desc: 'Concatenate values' },
      { name: 'ARRAY_AGG', sig: 'ARRAY_AGG(expr)', desc: 'Aggregate into array' },

      // Window
      { name: 'ROW_NUMBER', sig: 'ROW_NUMBER() OVER(...)', desc: 'Sequential row number' },
      { name: 'RANK', sig: 'RANK() OVER(...)', desc: 'Rank with gaps' },
      { name: 'DENSE_RANK', sig: 'DENSE_RANK() OVER(...)', desc: 'Rank without gaps' },
      { name: 'LEAD', sig: 'LEAD(expr, offset) OVER(...)', desc: 'Value from next row' },
      { name: 'LAG', sig: 'LAG(expr, offset) OVER(...)', desc: 'Value from previous row' },
      { name: 'FIRST_VALUE', sig: 'FIRST_VALUE(expr) OVER(...)', desc: 'First value in window' },
      { name: 'LAST_VALUE', sig: 'LAST_VALUE(expr) OVER(...)', desc: 'Last value in window' },

      // String
      { name: 'CONCAT', sig: 'CONCAT(str1, str2, ...)', desc: 'Concatenate strings' },
      { name: 'SUBSTRING', sig: 'SUBSTRING(str, start, length)', desc: 'Extract substring' },
      { name: 'TRIM', sig: 'TRIM(str)', desc: 'Remove whitespace' },
      { name: 'UPPER', sig: 'UPPER(str)', desc: 'Convert to uppercase' },
      { name: 'LOWER', sig: 'LOWER(str)', desc: 'Convert to lowercase' },
      { name: 'REPLACE', sig: 'REPLACE(str, from, to)', desc: 'Replace substring' },
      { name: 'SPLIT', sig: 'SPLIT(str, delimiter)', desc: 'Split string into array' },

      // Date/Time
      { name: 'CURRENT_TIMESTAMP', sig: 'CURRENT_TIMESTAMP()', desc: 'Current timestamp' },
      { name: 'CURRENT_DATE', sig: 'CURRENT_DATE()', desc: 'Current date' },
      { name: 'DATE_TRUNC', sig: 'DATE_TRUNC(unit, date)', desc: 'Truncate date' },
      { name: 'DATEADD', sig: 'DATEADD(unit, amount, date)', desc: 'Add to date' },
      { name: 'DATEDIFF', sig: 'DATEDIFF(unit, date1, date2)', desc: 'Difference between dates' },
      { name: 'TO_DATE', sig: 'TO_DATE(str, format)', desc: 'Convert to date' },
      { name: 'TO_TIMESTAMP', sig: 'TO_TIMESTAMP(str, format)', desc: 'Convert to timestamp' },

      // Conversion
      { name: 'CAST', sig: 'CAST(expr AS type)', desc: 'Convert data type' },
      { name: 'TRY_CAST', sig: 'TRY_CAST(expr AS type)', desc: 'Convert or return NULL' },
      { name: 'TO_VARCHAR', sig: 'TO_VARCHAR(expr)', desc: 'Convert to string' },
      { name: 'TO_NUMBER', sig: 'TO_NUMBER(str, format)', desc: 'Convert to number' },

      // Conditional
      { name: 'COALESCE', sig: 'COALESCE(expr1, expr2, ...)', desc: 'First non-null value' },
      { name: 'NVL', sig: 'NVL(expr, default)', desc: 'Replace null with default' },
      { name: 'NVL2', sig: 'NVL2(expr, not_null, is_null)', desc: 'Conditional on null' },
      { name: 'IFF', sig: 'IFF(condition, true_val, false_val)', desc: 'If-then-else' },
      { name: 'NULLIF', sig: 'NULLIF(expr1, expr2)', desc: 'Return null if equal' },
      { name: 'ZEROIFNULL', sig: 'ZEROIFNULL(expr)', desc: 'Return 0 if null' },

      // Semi-structured
      { name: 'PARSE_JSON', sig: 'PARSE_JSON(str)', desc: 'Parse JSON string' },
      { name: 'TO_JSON', sig: 'TO_JSON(variant)', desc: 'Convert to JSON string' },
      { name: 'GET_PATH', sig: 'GET_PATH(variant, path)', desc: 'Extract by path' },
      { name: 'FLATTEN', sig: 'FLATTEN(input)', desc: 'Flatten array/object' },
      { name: 'OBJECT_CONSTRUCT', sig: 'OBJECT_CONSTRUCT(k1, v1, ...)', desc: 'Create object' },
      { name: 'ARRAY_CONSTRUCT', sig: 'ARRAY_CONSTRUCT(v1, v2, ...)', desc: 'Create array' },
    ];

    return functions.map(fn => {
      const item = new vscode.CompletionItem(fn.name, vscode.CompletionItemKind.Function);
      item.detail = fn.sig;
      item.documentation = fn.desc;
      item.insertText = new vscode.SnippetString(`${fn.name}($0)`);
      return item;
    });
  }

  private getSnippets(): SQLSnippet[] {
    return [
      {
        label: 'cte',
        insertText: 'WITH ${1:cte_name} AS (\n\tSELECT ${2:columns}\n\tFROM ${3:table}\n\tWHERE ${4:condition}\n)\nSELECT * FROM ${1:cte_name}',
        documentation: 'Common Table Expression (CTE)',
        detail: 'EDW Copilot Snippet',
      },
      {
        label: 'merge',
        insertText: 'MERGE INTO ${1:target_table} t\nUSING ${2:source_table} s\n\tON t.${3:key} = s.${3:key}\nWHEN MATCHED THEN\n\tUPDATE SET ${4:column} = s.${4:column}\nWHEN NOT MATCHED THEN\n\tINSERT (${5:columns})\n\tVALUES (${6:values})',
        documentation: 'MERGE statement for upsert operations',
        detail: 'EDW Copilot Snippet',
      },
      {
        label: 'scd2',
        insertText: '-- SCD Type 2: Close existing records\nUPDATE ${1:table}\nSET effective_end_date = CURRENT_TIMESTAMP(),\n    is_current = FALSE\nWHERE ${2:key} IN (SELECT ${2:key} FROM ${3:staging})\n  AND is_current = TRUE;\n\n-- Insert new versions\nINSERT INTO ${1:table} (${4:columns}, effective_start_date, effective_end_date, is_current)\nSELECT ${5:values}, CURRENT_TIMESTAMP(), NULL, TRUE\nFROM ${3:staging};',
        documentation: 'SCD Type 2 pattern for slowly changing dimensions',
        detail: 'EDW Copilot Snippet',
      },
      {
        label: 'incremental',
        insertText: '-- Incremental load pattern\nSET high_watermark = (SELECT COALESCE(MAX(${1:timestamp_col}), \'1900-01-01\'::TIMESTAMP) FROM ${2:target_table});\n\nINSERT INTO ${2:target_table}\nSELECT *\nFROM ${3:source_table}\nWHERE ${1:timestamp_col} > \\$high_watermark;',
        documentation: 'Incremental load with high watermark',
        detail: 'EDW Copilot Snippet',
      },
      {
        label: 'window_dedup',
        insertText: 'SELECT *\nFROM (\n\tSELECT\n\t\t*,\n\t\tROW_NUMBER() OVER (\n\t\t\tPARTITION BY ${1:partition_cols}\n\t\t\tORDER BY ${2:order_col} DESC\n\t\t) AS rn\n\tFROM ${3:table}\n)\nWHERE rn = 1',
        documentation: 'Deduplicate using ROW_NUMBER window function',
        detail: 'EDW Copilot Snippet',
      },
      {
        label: 'qualify_dedup',
        insertText: 'SELECT *\nFROM ${1:table}\nQUALIFY ROW_NUMBER() OVER (\n\tPARTITION BY ${2:partition_cols}\n\tORDER BY ${3:order_col} DESC\n) = 1',
        documentation: 'Deduplicate using QUALIFY (Snowflake-specific)',
        detail: 'EDW Copilot Snippet',
      },
      {
        label: 'pivot',
        insertText: 'SELECT *\nFROM ${1:table}\n\tPIVOT (\n\t\t${2:AGG_FUNC}(${3:value_col})\n\t\tFOR ${4:pivot_col} IN (${5:values})\n\t) AS p',
        documentation: 'PIVOT to rotate rows into columns',
        detail: 'EDW Copilot Snippet',
      },
      {
        label: 'flatten_json',
        insertText: 'SELECT\n\t${1:base_cols},\n\tf.value:${2:json_key}::${3:type} AS ${4:alias}\nFROM ${5:table},\n\tLATERAL FLATTEN(input => ${6:json_col}) f',
        documentation: 'Flatten JSON array into rows',
        detail: 'EDW Copilot Snippet',
      },
    ];
  }
}
