import * as vscode from 'vscode';
import { QueryExecutor } from '../connection/query-executor';
import { ConnectionManager } from '../connection/connection-manager';
import { logger } from '../utils/logger';

export class ExecuteCommand {
  private queryExecutor: QueryExecutor;
  private connectionManager: ConnectionManager;

  constructor(queryExecutor: QueryExecutor, connectionManager: ConnectionManager) {
    this.queryExecutor = queryExecutor;
    this.connectionManager = connectionManager;
  }

  async executeQuery(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('No active editor');
      return;
    }

    if (!this.connectionManager.isConnected()) {
      const action = await vscode.window.showWarningMessage(
        'Not connected to Snowflake',
        'Connect Now'
      );
      if (action === 'Connect Now') {
        await vscode.commands.executeCommand('edwCopilot.connect');
      }
      return;
    }

    const selection = editor.selection;
    const sql = selection.isEmpty
      ? editor.document.getText()
      : editor.document.getText(selection);

    if (!sql.trim()) {
      void vscode.window.showWarningMessage('No SQL to execute');
      return;
    }

    await this.runQuery(sql);
  }

  async executeSelectedQuery(): Promise<void> {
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

    if (!this.connectionManager.isConnected()) {
      void vscode.window.showWarningMessage('Not connected to Snowflake');
      return;
    }

    const sql = editor.document.getText(selection);
    await this.runQuery(sql);
  }

  async executeQueryAtCursor(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('No active editor');
      return;
    }

    if (!this.connectionManager.isConnected()) {
      void vscode.window.showWarningMessage('Not connected to Snowflake');
      return;
    }

    // Find the SQL statement at cursor
    const sql = this.getSqlAtCursor(editor);
    if (!sql) {
      void vscode.window.showWarningMessage('No SQL statement found at cursor');
      return;
    }

    await this.runQuery(sql);
  }

  private async runQuery(sql: string): Promise<void> {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Executing query...',
        cancellable: true,
      },
      async (progress, token) => {
        try {
          const startTime = Date.now();

          progress.report({ message: 'Running...' });

          const result = await this.queryExecutor.execute(sql, {
            onProgress: message => {
              progress.report({ message });
            },
            cancellationToken: token,
          });

          if (token.isCancellationRequested) {
            return;
          }

          const duration = ((Date.now() - startTime) / 1000).toFixed(2);

          if (result.rows && result.rows.length > 0) {
            // Show results in output panel or webview
            await this.showResults(result, duration);
          } else {
            void vscode.window.showInformationMessage(
              `Query executed successfully (${duration}s). ${result.rowCount || 0} rows affected.`
            );
          }

          logger.info('Query executed', {
            duration,
            rowCount: result.rowCount,
          });
        } catch (error) {
          logger.error('Query execution failed', error);
          void vscode.window.showErrorMessage(
            `Query failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        }
      }
    );
  }

  private async showResults(
    result: { rows: Record<string, unknown>[]; columns: string[]; rowCount: number },
    duration: string
  ): Promise<void> {
    // Create a webview panel for results
    const panel = vscode.window.createWebviewPanel(
      'queryResults',
      `Query Results (${result.rowCount} rows)`,
      vscode.ViewColumn.Two,
      { enableScripts: true }
    );

    panel.webview.html = this.getResultsHtml(result, duration);
  }

  private getResultsHtml(
    result: { rows: Record<string, unknown>[]; columns: string[]; rowCount: number },
    duration: string
  ): string {
    const rows = result.rows.slice(0, 1000); // Limit to 1000 rows
    const columns = result.columns;

    const headerRow = columns.map(col => `<th>${this.escapeHtml(col)}</th>`).join('');
    const dataRows = rows
      .map(
        row =>
          `<tr>${columns
            .map(col => `<td>${this.escapeHtml(String(row[col] ?? 'NULL'))}</td>`)
            .join('')}</tr>`
      )
      .join('');

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body {
            font-family: var(--vscode-font-family);
            padding: 10px;
            color: var(--vscode-foreground);
          }
          .stats {
            margin-bottom: 15px;
            padding: 10px;
            background: var(--vscode-editor-background);
            border-radius: 5px;
          }
          table {
            border-collapse: collapse;
            width: 100%;
            font-size: 13px;
          }
          th, td {
            border: 1px solid var(--vscode-panel-border);
            padding: 8px 12px;
            text-align: left;
          }
          th {
            background: var(--vscode-editor-selectionBackground);
            font-weight: 600;
            position: sticky;
            top: 0;
          }
          tr:hover {
            background: var(--vscode-list-hoverBackground);
          }
          .null {
            color: var(--vscode-descriptionForeground);
            font-style: italic;
          }
          .overflow {
            max-width: 300px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
        </style>
      </head>
      <body>
        <div class="stats">
          <strong>${result.rowCount}</strong> rows returned in <strong>${duration}s</strong>
          ${result.rowCount > 1000 ? ' (showing first 1000)' : ''}
        </div>
        <table>
          <thead><tr>${headerRow}</tr></thead>
          <tbody>${dataRows}</tbody>
        </table>
      </body>
      </html>
    `;
  }

  private getSqlAtCursor(editor: vscode.TextEditor): string | undefined {
    const document = editor.document;
    const position = editor.selection.active;
    const text = document.getText();

    // Split by semicolons to find individual statements
    const statements = this.splitSqlStatements(text);

    // Find which statement contains the cursor
    let offset = 0;
    const cursorOffset = document.offsetAt(position);

    for (const statement of statements) {
      const statementStart = offset;
      const statementEnd = offset + statement.length;

      if (cursorOffset >= statementStart && cursorOffset <= statementEnd) {
        const trimmed = statement.trim();
        if (trimmed) {
          return trimmed;
        }
      }

      offset = statementEnd + 1; // +1 for semicolon
    }

    return undefined;
  }

  private splitSqlStatements(sql: string): string[] {
    const statements: string[] = [];
    let current = '';
    let inString = false;
    let stringChar = '';
    let inComment = false;
    let commentType = '';

    for (let i = 0; i < sql.length; i++) {
      const char = sql[i];
      const nextChar = sql[i + 1];

      // Handle comments
      if (!inString) {
        if (char === '-' && nextChar === '-' && !inComment) {
          inComment = true;
          commentType = 'line';
          current += char;
          continue;
        }
        if (char === '/' && nextChar === '*' && !inComment) {
          inComment = true;
          commentType = 'block';
          current += char;
          continue;
        }
        if (inComment && commentType === 'line' && char === '\n') {
          inComment = false;
          current += char;
          continue;
        }
        if (inComment && commentType === 'block' && char === '*' && nextChar === '/') {
          current += char + nextChar;
          i++;
          inComment = false;
          continue;
        }
      }

      // Handle strings
      if (!inComment && (char === "'" || char === '"')) {
        if (!inString) {
          inString = true;
          stringChar = char;
        } else if (char === stringChar) {
          // Check for escaped quote
          if (nextChar === char) {
            current += char;
            i++;
          } else {
            inString = false;
          }
        }
      }

      // Handle semicolon
      if (char === ';' && !inString && !inComment) {
        statements.push(current);
        current = '';
        continue;
      }

      current += char;
    }

    // Add remaining content
    if (current.trim()) {
      statements.push(current);
    }

    return statements;
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
