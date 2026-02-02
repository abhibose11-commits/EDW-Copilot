import * as vscode from 'vscode';
import { LLMGateway } from '../llm/llm-gateway';
import { AssistantWebviewProvider } from '../ui/assistant-webview';
import { ConnectionManager } from '../connection/connection-manager';
import { logger } from '../utils/logger';

export class ChatCommand {
  private llmGateway: LLMGateway;
  private webviewProvider: AssistantWebviewProvider;
  private connectionManager: ConnectionManager;

  constructor(
    llmGateway: LLMGateway,
    webviewProvider: AssistantWebviewProvider,
    connectionManager: ConnectionManager
  ) {
    this.llmGateway = llmGateway;
    this.webviewProvider = webviewProvider;
    this.connectionManager = connectionManager;
  }

  async showAssistant(): Promise<void> {
    await vscode.commands.executeCommand('edwCopilot.assistant.focus');
  }

  async askQuestion(): Promise<void> {
    const question = await vscode.window.showInputBox({
      prompt: 'Ask EDW Copilot a question',
      placeHolder: 'How do I optimize this query?',
      ignoreFocusOut: true,
    });

    if (!question) {
      return;
    }

    // Get current SQL context if available
    const editor = vscode.window.activeTextEditor;
    let sqlContext = '';

    if (editor && this.isSqlDocument(editor.document)) {
      const selection = editor.selection;
      sqlContext = selection.isEmpty
        ? editor.document.getText()
        : editor.document.getText(selection);
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Thinking...',
        cancellable: true,
      },
      async (progress, token) => {
        try {
          const response = await this.llmGateway.chat({
            message: question,
            sql: sqlContext || undefined,
            requestType: 'chat',
            context: {
              connected: this.connectionManager.isConnected(),
            },
          });

          if (token.isCancellationRequested) {
            return;
          }

          // Show response in webview
          this.webviewProvider.addMessage({
            role: 'user',
            content: question,
            timestamp: new Date(),
          });

          this.webviewProvider.addMessage({
            role: 'assistant',
            content: response.response,
            timestamp: new Date(),
            metadata: {
              provider: response.provider,
              tokens: response.tokensUsed,
            },
          });

          // Focus the assistant panel
          await this.showAssistant();
        } catch (error) {
          logger.error('Chat failed', error);
          void vscode.window.showErrorMessage(
            `Failed to get response: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        }
      }
    );
  }

  async explainSelection(): Promise<void> {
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
        title: 'Explaining SQL...',
        cancellable: true,
      },
      async (progress, token) => {
        try {
          const response = await this.llmGateway.explain({
            sql,
            requestType: 'explain',
          });

          if (token.isCancellationRequested) {
            return;
          }

          // Show in webview
          this.webviewProvider.addMessage({
            role: 'user',
            content: `Explain this SQL:\n\`\`\`sql\n${sql}\n\`\`\``,
            timestamp: new Date(),
          });

          this.webviewProvider.addMessage({
            role: 'assistant',
            content: response.response,
            timestamp: new Date(),
            metadata: {
              provider: response.provider,
            },
          });

          await this.showAssistant();
        } catch (error) {
          logger.error('Explain failed', error);
          void vscode.window.showErrorMessage('Failed to explain SQL');
        }
      }
    );
  }

  async generateSQL(): Promise<void> {
    const description = await vscode.window.showInputBox({
      prompt: 'Describe the SQL you want to generate',
      placeHolder: 'Get all orders from the last 30 days with customer details',
      ignoreFocusOut: true,
    });

    if (!description) {
      return;
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Generating SQL...',
        cancellable: true,
      },
      async (progress, token) => {
        try {
          // Get schema context if connected
          let schemaContext = '';
          if (this.connectionManager.isConnected()) {
            progress.report({ message: 'Getting schema context...' });
            try {
              const tables = await this.connectionManager.getTables();
              schemaContext = `Available tables: ${tables.slice(0, 20).join(', ')}`;
            } catch {
              // Ignore schema errors
            }
          }

          progress.report({ message: 'Generating SQL...' });

          const response = await this.llmGateway.generate({
            message: description,
            requestType: 'generate',
            context: {
              schema: schemaContext,
            },
          });

          if (token.isCancellationRequested) {
            return;
          }

          // Extract SQL from response
          const sqlMatch = response.response.match(/```sql\n?([\s\S]*?)```/);
          const generatedSql = sqlMatch ? sqlMatch[1].trim() : response.response;

          // Show in webview
          this.webviewProvider.addMessage({
            role: 'user',
            content: `Generate SQL: ${description}`,
            timestamp: new Date(),
          });

          this.webviewProvider.addMessage({
            role: 'assistant',
            content: response.response,
            timestamp: new Date(),
            metadata: {
              provider: response.provider,
            },
          });

          // Ask what to do with the generated SQL
          const action = await vscode.window.showQuickPick(
            ['Insert into editor', 'Copy to clipboard', 'Create new file', 'Cancel'],
            { placeHolder: 'What would you like to do with the generated SQL?' }
          );

          switch (action) {
            case 'Insert into editor':
              await this.insertIntoEditor(generatedSql);
              break;
            case 'Copy to clipboard':
              await vscode.env.clipboard.writeText(generatedSql);
              void vscode.window.showInformationMessage('SQL copied to clipboard');
              break;
            case 'Create new file':
              await this.createNewSqlFile(generatedSql);
              break;
          }

          await this.showAssistant();
        } catch (error) {
          logger.error('Generate failed', error);
          void vscode.window.showErrorMessage('Failed to generate SQL');
        }
      }
    );
  }

  async suggestFix(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('No active editor');
      return;
    }

    const document = editor.document;
    if (!this.isSqlDocument(document)) {
      void vscode.window.showWarningMessage('Current file is not a SQL file');
      return;
    }

    // Get current diagnostics
    const diagnostics = vscode.languages.getDiagnostics(document.uri);
    const sqlDiagnostics = diagnostics.filter(
      d => d.source === 'EDW Copilot' || d.source === 'SQLFluff'
    );

    if (sqlDiagnostics.length === 0) {
      void vscode.window.showInformationMessage('No issues found in current file');
      return;
    }

    // Get fix suggestions for each issue
    const sql = document.getText();
    const issues = sqlDiagnostics.map(d => ({
      message: d.message,
      line: d.range.start.line + 1,
      severity: d.severity,
    }));

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Getting fix suggestions...',
        cancellable: true,
      },
      async (progress, token) => {
        try {
          const response = await this.llmGateway.fix({
            sql,
            requestType: 'fix',
            context: {
              issues,
            },
          });

          if (token.isCancellationRequested) {
            return;
          }

          // Show suggestions in webview
          this.webviewProvider.addMessage({
            role: 'user',
            content: `Fix ${issues.length} issues in my SQL`,
            timestamp: new Date(),
          });

          this.webviewProvider.addMessage({
            role: 'assistant',
            content: response.response,
            timestamp: new Date(),
            metadata: {
              provider: response.provider,
            },
          });

          // If fixed SQL is available, offer to apply
          if (response.optimizedSql && response.optimizedSql !== sql) {
            const apply = await vscode.window.showQuickPick(['Apply fixes', 'Show diff', 'Cancel'], {
              placeHolder: 'Fixed SQL is ready',
            });

            if (apply === 'Apply fixes') {
              const edit = new vscode.WorkspaceEdit();
              const fullRange = new vscode.Range(
                document.positionAt(0),
                document.positionAt(sql.length)
              );
              edit.replace(document.uri, fullRange, response.optimizedSql);
              await vscode.workspace.applyEdit(edit);
              void vscode.window.showInformationMessage('Fixes applied');
            } else if (apply === 'Show diff') {
              await this.showDiff(sql, response.optimizedSql, document.uri);
            }
          }

          await this.showAssistant();
        } catch (error) {
          logger.error('Fix suggestion failed', error);
          void vscode.window.showErrorMessage('Failed to get fix suggestions');
        }
      }
    );
  }

  private async insertIntoEditor(sql: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
      await editor.edit(editBuilder => {
        if (editor.selection.isEmpty) {
          editBuilder.insert(editor.selection.active, sql);
        } else {
          editBuilder.replace(editor.selection, sql);
        }
      });
    } else {
      await this.createNewSqlFile(sql);
    }
  }

  private async createNewSqlFile(sql: string): Promise<void> {
    const document = await vscode.workspace.openTextDocument({
      content: sql,
      language: 'sql',
    });
    await vscode.window.showTextDocument(document);
  }

  private async showDiff(original: string, fixed: string, uri: vscode.Uri): Promise<void> {
    const originalUri = uri.with({ scheme: 'edw-original' });
    const fixedUri = uri.with({ scheme: 'edw-fixed' });

    const originalProvider = new (class implements vscode.TextDocumentContentProvider {
      provideTextDocumentContent(): string {
        return original;
      }
    })();

    const fixedProvider = new (class implements vscode.TextDocumentContentProvider {
      provideTextDocumentContent(): string {
        return fixed;
      }
    })();

    const disposable1 = vscode.workspace.registerTextDocumentContentProvider(
      'edw-original',
      originalProvider
    );
    const disposable2 = vscode.workspace.registerTextDocumentContentProvider(
      'edw-fixed',
      fixedProvider
    );

    await vscode.commands.executeCommand('vscode.diff', originalUri, fixedUri, 'Original ↔ Fixed');

    setTimeout(() => {
      disposable1.dispose();
      disposable2.dispose();
    }, 60000);
  }

  private isSqlDocument(document: vscode.TextDocument): boolean {
    return (
      document.languageId === 'sql' ||
      document.languageId === 'snowflake-sql' ||
      document.fileName.endsWith('.sql')
    );
  }
}
