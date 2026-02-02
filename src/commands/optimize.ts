import * as vscode from 'vscode';
import { OptimizationEngine } from '../analysis/optimization-engine';
import { LLMGateway } from '../llm/llm-gateway';
import { logger } from '../utils/logger';
import { OptimizeOptions } from './types';

export class OptimizeCommand {
  private optimizationEngine: OptimizationEngine;
  private llmGateway: LLMGateway;

  constructor(optimizationEngine: OptimizationEngine, llmGateway: LLMGateway) {
    this.optimizationEngine = optimizationEngine;
    this.llmGateway = llmGateway;
  }

  async optimizeCurrentDocument(options: OptimizeOptions = {}): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('No active SQL file to optimize');
      return;
    }

    const document = editor.document;
    if (!this.isSqlDocument(document)) {
      void vscode.window.showWarningMessage('Current file is not a SQL file');
      return;
    }

    const sql = document.getText();
    await this.optimizeSql(sql, document.uri, options);
  }

  async optimizeSelection(options: OptimizeOptions = {}): Promise<void> {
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
    await this.optimizeSqlSelection(sql, editor, selection, options);
  }

  private async optimizeSql(
    sql: string,
    uri: vscode.Uri,
    options: OptimizeOptions
  ): Promise<void> {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Optimizing SQL...',
        cancellable: true,
      },
      async (progress, token) => {
        try {
          progress.report({ message: 'Analyzing query patterns...', increment: 30 });

          // Get rule-based suggestions
          const suggestions = await this.optimizationEngine.optimize(sql);

          if (token.isCancellationRequested) {
            return;
          }

          progress.report({ message: 'Getting AI optimization suggestions...', increment: 40 });

          // Get AI optimization
          const aiResponse = await this.llmGateway.optimize({
            sql,
            requestType: 'optimize',
            context: {
              aggressive: options.aggressive,
            },
          });

          if (token.isCancellationRequested) {
            return;
          }

          progress.report({ message: 'Preparing results...', increment: 30 });

          // Combine suggestions
          const allSuggestions = [
            ...suggestions.map(s => ({
              label: `$(tools) ${s.title}`,
              description: s.category,
              detail: s.description,
              suggestion: s,
            })),
            ...aiResponse.recommendations.map(r => ({
              label: `$(sparkle) ${r.title}`,
              description: `AI: ${r.category}`,
              detail: r.description,
              recommendation: r,
            })),
          ];

          if (allSuggestions.length === 0) {
            void vscode.window.showInformationMessage(
              'No optimization suggestions found. Your SQL looks good!'
            );
            return;
          }

          // Show quick pick with suggestions
          const selected = await vscode.window.showQuickPick(allSuggestions, {
            title: 'Optimization Suggestions',
            placeHolder: 'Select an optimization to apply',
            canPickMany: true,
          });

          if (!selected || selected.length === 0) {
            return;
          }

          // Apply selected optimizations
          if (aiResponse.optimizedSql && aiResponse.optimizedSql !== sql) {
            const applyAI = await vscode.window.showQuickPick(['Yes', 'No', 'Show Diff'], {
              placeHolder: 'Apply AI-optimized SQL?',
            });

            if (applyAI === 'Show Diff') {
              await this.showDiff(sql, aiResponse.optimizedSql, uri);
            } else if (applyAI === 'Yes') {
              await this.applyOptimization(uri, aiResponse.optimizedSql, options);
            }
          }

          logger.info('Optimization completed', {
            suggestions: allSuggestions.length,
            selected: selected.length,
          });
        } catch (error) {
          logger.error('Optimization failed', error);
          void vscode.window.showErrorMessage(
            `Optimization failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        }
      }
    );
  }

  private async optimizeSqlSelection(
    sql: string,
    editor: vscode.TextEditor,
    selection: vscode.Selection,
    options: OptimizeOptions
  ): Promise<void> {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Optimizing selection...',
        cancellable: true,
      },
      async (progress, token) => {
        try {
          progress.report({ message: 'Getting AI optimization...', increment: 50 });

          const aiResponse = await this.llmGateway.optimize({
            sql,
            requestType: 'optimize',
            context: {
              aggressive: options.aggressive,
            },
          });

          if (token.isCancellationRequested) {
            return;
          }

          progress.report({ message: 'Preparing results...', increment: 50 });

          if (!aiResponse.optimizedSql || aiResponse.optimizedSql === sql) {
            void vscode.window.showInformationMessage('No optimizations suggested for selection');
            return;
          }

          // Show preview and ask to apply
          const action = await vscode.window.showQuickPick(
            ['Apply', 'Show Diff', 'Cancel'],
            { placeHolder: 'Optimized SQL ready. What would you like to do?' }
          );

          if (action === 'Apply') {
            await editor.edit(editBuilder => {
              editBuilder.replace(selection, aiResponse.optimizedSql!);
            });
            void vscode.window.showInformationMessage('Optimization applied');
          } else if (action === 'Show Diff') {
            await this.showSelectionDiff(sql, aiResponse.optimizedSql);
          }
        } catch (error) {
          logger.error('Selection optimization failed', error);
          void vscode.window.showErrorMessage('Optimization failed');
        }
      }
    );
  }

  private async showDiff(original: string, optimized: string, uri: vscode.Uri): Promise<void> {
    const originalUri = uri.with({ scheme: 'edw-original' });
    const optimizedUri = uri.with({ scheme: 'edw-optimized' });

    // Register content providers
    const originalProvider = new (class implements vscode.TextDocumentContentProvider {
      provideTextDocumentContent(): string {
        return original;
      }
    })();

    const optimizedProvider = new (class implements vscode.TextDocumentContentProvider {
      provideTextDocumentContent(): string {
        return optimized;
      }
    })();

    const disposable1 = vscode.workspace.registerTextDocumentContentProvider(
      'edw-original',
      originalProvider
    );
    const disposable2 = vscode.workspace.registerTextDocumentContentProvider(
      'edw-optimized',
      optimizedProvider
    );

    await vscode.commands.executeCommand(
      'vscode.diff',
      originalUri,
      optimizedUri,
      'Original ↔ Optimized'
    );

    // Clean up after a delay
    setTimeout(() => {
      disposable1.dispose();
      disposable2.dispose();
    }, 60000);
  }

  private async showSelectionDiff(original: string, optimized: string): Promise<void> {
    const panel = vscode.window.createWebviewPanel(
      'sqlDiff',
      'SQL Optimization Preview',
      vscode.ViewColumn.Beside,
      { enableScripts: false }
    );

    panel.webview.html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: var(--vscode-font-family); padding: 20px; }
          h3 { color: var(--vscode-foreground); }
          pre {
            background: var(--vscode-editor-background);
            padding: 15px;
            border-radius: 5px;
            overflow-x: auto;
          }
          .original { border-left: 3px solid #f44336; }
          .optimized { border-left: 3px solid #4caf50; }
        </style>
      </head>
      <body>
        <h3>Original SQL</h3>
        <pre class="original">${this.escapeHtml(original)}</pre>
        <h3>Optimized SQL</h3>
        <pre class="optimized">${this.escapeHtml(optimized)}</pre>
      </body>
      </html>
    `;
  }

  private async applyOptimization(
    uri: vscode.Uri,
    optimizedSql: string,
    options: OptimizeOptions
  ): Promise<void> {
    const document = await vscode.workspace.openTextDocument(uri);
    const edit = new vscode.WorkspaceEdit();

    const fullRange = new vscode.Range(
      document.positionAt(0),
      document.positionAt(document.getText().length)
    );

    edit.replace(uri, fullRange, optimizedSql);
    await vscode.workspace.applyEdit(edit);

    if (!options.preserveFormatting) {
      await vscode.commands.executeCommand('editor.action.formatDocument');
    }

    void vscode.window.showInformationMessage('Optimization applied successfully');
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  private isSqlDocument(document: vscode.TextDocument): boolean {
    return (
      document.languageId === 'sql' ||
      document.languageId === 'snowflake-sql' ||
      document.fileName.endsWith('.sql')
    );
  }
}
