import * as vscode from 'vscode';
import { SQLFluffRunner } from '../standards/sqlfluff-runner';
import { StandardsChecker } from '../standards/standards-checker';
import { logger } from '../utils/logger';
import { FormatOptions } from './types';

export class FormatCommand {
  private sqlfluffRunner: SQLFluffRunner;
  private standardsChecker: StandardsChecker;

  constructor(sqlfluffRunner: SQLFluffRunner, standardsChecker: StandardsChecker) {
    this.sqlfluffRunner = sqlfluffRunner;
    this.standardsChecker = standardsChecker;
  }

  async formatCurrentDocument(options: FormatOptions = {}): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('No active SQL file to format');
      return;
    }

    const document = editor.document;
    if (!this.isSqlDocument(document)) {
      void vscode.window.showWarningMessage('Current file is not a SQL file');
      return;
    }

    await this.formatDocument(document, options);
  }

  async formatDocument(
    document: vscode.TextDocument,
    options: FormatOptions = {}
  ): Promise<void> {
    const sql = document.getText();

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Formatting SQL...',
        cancellable: false,
      },
      async progress => {
        try {
          let formattedSql = sql;

          if (options.useSqlfluff !== false) {
            progress.report({ message: 'Running SQLFluff fix...', increment: 50 });

            try {
              formattedSql = await this.sqlfluffRunner.fix(sql);
            } catch (error) {
              logger.warn('SQLFluff formatting failed, using fallback', error);
              // Fall back to basic formatting
              formattedSql = this.basicFormat(sql);
            }
          } else {
            progress.report({ message: 'Applying basic formatting...', increment: 50 });
            formattedSql = this.basicFormat(sql);
          }

          if (options.useStandards !== false) {
            progress.report({ message: 'Applying standards fixes...', increment: 50 });

            // Apply auto-fixable standards
            const violations = await this.standardsChecker.checkSQL(
              formattedSql,
              document.fileName
            );

            for (const violation of violations) {
              if (violation.fix) {
                try {
                  formattedSql = await violation.fix(formattedSql, violation);
                } catch (error) {
                  logger.warn(`Failed to apply fix for ${violation.rule}`, error);
                }
              }
            }
          }

          if (formattedSql !== sql) {
            const edit = new vscode.WorkspaceEdit();
            const fullRange = new vscode.Range(
              document.positionAt(0),
              document.positionAt(sql.length)
            );
            edit.replace(document.uri, fullRange, formattedSql);
            await vscode.workspace.applyEdit(edit);
            void vscode.window.showInformationMessage('SQL formatted successfully');
          } else {
            void vscode.window.showInformationMessage('SQL is already well formatted');
          }

          logger.info('Format completed', { file: document.fileName });
        } catch (error) {
          logger.error('Format failed', error);
          void vscode.window.showErrorMessage(
            `Format failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        }
      }
    );
  }

  async formatSelection(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('No active editor');
      return;
    }

    const selection = editor.selection;
    if (selection.isEmpty) {
      void vscode.window.showWarningMessage('No SQL selected');
      return;
    }

    const sql = editor.document.getText(selection);

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Formatting selection...',
        cancellable: false,
      },
      async () => {
        try {
          let formattedSql: string;

          try {
            formattedSql = await this.sqlfluffRunner.fix(sql);
          } catch {
            formattedSql = this.basicFormat(sql);
          }

          if (formattedSql !== sql) {
            await editor.edit(editBuilder => {
              editBuilder.replace(selection, formattedSql);
            });
            void vscode.window.showInformationMessage('Selection formatted');
          } else {
            void vscode.window.showInformationMessage('Selection is already well formatted');
          }
        } catch (error) {
          logger.error('Selection format failed', error);
          void vscode.window.showErrorMessage('Format failed');
        }
      }
    );
  }

  private basicFormat(sql: string): string {
    // Basic SQL formatting when SQLFluff is not available
    let formatted = sql;

    // Normalize line endings
    formatted = formatted.replace(/\r\n/g, '\n');

    // Keywords to uppercase
    const keywords = [
      'SELECT',
      'FROM',
      'WHERE',
      'JOIN',
      'LEFT',
      'RIGHT',
      'INNER',
      'OUTER',
      'FULL',
      'CROSS',
      'ON',
      'AND',
      'OR',
      'NOT',
      'IN',
      'EXISTS',
      'BETWEEN',
      'LIKE',
      'IS',
      'NULL',
      'ORDER',
      'BY',
      'GROUP',
      'HAVING',
      'LIMIT',
      'OFFSET',
      'UNION',
      'ALL',
      'EXCEPT',
      'INTERSECT',
      'WITH',
      'AS',
      'DISTINCT',
      'CASE',
      'WHEN',
      'THEN',
      'ELSE',
      'END',
      'CREATE',
      'ALTER',
      'DROP',
      'INSERT',
      'INTO',
      'VALUES',
      'UPDATE',
      'SET',
      'DELETE',
      'MERGE',
      'USING',
      'MATCHED',
      'TABLE',
      'VIEW',
      'INDEX',
      'SCHEMA',
      'DATABASE',
      'GRANT',
      'REVOKE',
      'BEGIN',
      'COMMIT',
      'ROLLBACK',
      'TRANSACTION',
      'QUALIFY',
      'PIVOT',
      'UNPIVOT',
      'SAMPLE',
      'LATERAL',
      'FLATTEN',
      'CLUSTER',
      'PARTITION',
      'OVER',
      'WINDOW',
      'ROWS',
      'RANGE',
      'PRECEDING',
      'FOLLOWING',
      'UNBOUNDED',
      'CURRENT',
      'ROW',
      'ASC',
      'DESC',
      'NULLS',
      'FIRST',
      'LAST',
      'TRUE',
      'FALSE',
    ];

    for (const keyword of keywords) {
      const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
      formatted = formatted.replace(regex, keyword);
    }

    // Add newlines before major clauses
    const clauseKeywords = [
      'SELECT',
      'FROM',
      'WHERE',
      'JOIN',
      'LEFT JOIN',
      'RIGHT JOIN',
      'INNER JOIN',
      'FULL OUTER JOIN',
      'CROSS JOIN',
      'ORDER BY',
      'GROUP BY',
      'HAVING',
      'UNION',
      'UNION ALL',
      'EXCEPT',
      'INTERSECT',
      'LIMIT',
      'QUALIFY',
    ];

    for (const clause of clauseKeywords) {
      const regex = new RegExp(`(?<!^)\\s*(${clause.replace(/ /g, '\\s+')})\\b`, 'gi');
      formatted = formatted.replace(regex, '\n$1');
    }

    // Indent after SELECT, FROM, WHERE, etc.
    const lines = formatted.split('\n');
    const indentedLines: string[] = [];
    let indentLevel = 0;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        indentedLines.push('');
        continue;
      }

      // Decrease indent for closing
      if (trimmed.startsWith(')') || trimmed === 'END') {
        indentLevel = Math.max(0, indentLevel - 1);
      }

      // Apply indent
      const indent = '    '.repeat(indentLevel);
      indentedLines.push(indent + trimmed);

      // Increase indent for opening
      if (trimmed.endsWith('(') || trimmed === 'CASE' || /\bAS\s*\($/.test(trimmed)) {
        indentLevel++;
      }
    }

    return indentedLines.join('\n');
  }

  private isSqlDocument(document: vscode.TextDocument): boolean {
    return (
      document.languageId === 'sql' ||
      document.languageId === 'snowflake-sql' ||
      document.fileName.endsWith('.sql')
    );
  }
}
