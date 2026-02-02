import * as vscode from 'vscode';
import { LLMGateway } from '../llm/llm-gateway';
import { AssistantWebviewProvider } from '../ui/assistant-webview';
import { ConnectionManager } from '../connection/connection-manager';
import { logger } from '../utils/logger';

// Snowflake Query ID format: UUID
const QUERY_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OptimizeByQueryIdOptions {
  aggressive?: boolean;
  includeLineage?: boolean;
}

export class OptimizeByQueryIdCommand {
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

  /**
   * Execute optimization from command palette.
   * Prompts user for Query ID.
   */
  async executeFromPalette(): Promise<void> {
    // Check connection first
    if (!this.connectionManager.isConnected()) {
      const connect = await vscode.window.showWarningMessage(
        'Not connected to Snowflake. Query ID optimization requires a connection.',
        'Connect',
        'Cancel'
      );
      if (connect === 'Connect') {
        await vscode.commands.executeCommand('edwCopilot.connect');
      }
      return;
    }

    // Prompt for Query ID
    const queryId = await this.promptForQueryId();
    if (!queryId) {
      return;
    }

    // Prompt for options
    const options = await this.promptForOptions();

    await this.performOptimization(queryId, options);
  }

  /**
   * Execute optimization from webview sidebar.
   * Query ID is provided directly.
   */
  async executeFromSidebar(
    queryId: string,
    options?: OptimizeByQueryIdOptions
  ): Promise<void> {
    if (!this.validateQueryId(queryId)) {
      void vscode.window.showErrorMessage('Invalid Query ID format. Expected UUID format.');
      return;
    }

    if (!this.connectionManager.isConnected()) {
      void vscode.window.showErrorMessage('Not connected to Snowflake. Please connect first.');
      return;
    }

    await this.performOptimization(queryId, options || {});
  }

  /**
   * Prompt user for Query ID.
   */
  private async promptForQueryId(): Promise<string | undefined> {
    const queryId = await vscode.window.showInputBox({
      prompt: 'Enter Snowflake Query ID',
      placeHolder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
      validateInput: (value) => {
        if (!value) {
          return 'Query ID is required';
        }
        if (!QUERY_ID_REGEX.test(value.trim())) {
          return 'Invalid Query ID format. Expected UUID format (e.g., 01b37a4f-0201-a5f1-0000-00001f0b1234)';
        }
        return undefined;
      },
    });

    return queryId?.trim();
  }

  /**
   * Prompt user for optimization options.
   */
  private async promptForOptions(): Promise<OptimizeByQueryIdOptions> {
    const options: OptimizeByQueryIdOptions = {};

    const items: vscode.QuickPickItem[] = [
      {
        label: '$(zap) Standard Optimization',
        description: 'Recommended optimizations based on execution metrics',
        picked: true,
      },
      {
        label: '$(rocket) Aggressive Optimization',
        description: 'Include significant query rewrites',
        picked: false,
      },
    ];

    const selected = await vscode.window.showQuickPick(items, {
      title: 'Optimization Mode',
      canPickMany: false,
    });

    if (selected?.label.includes('Aggressive')) {
      options.aggressive = true;
    }

    return options;
  }

  /**
   * Validate Query ID format.
   */
  private validateQueryId(queryId: string): boolean {
    return QUERY_ID_REGEX.test(queryId.trim());
  }

  /**
   * Perform the optimization.
   */
  private async performOptimization(
    queryId: string,
    options: OptimizeByQueryIdOptions
  ): Promise<void> {
    // Show progress
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Optimizing Query',
        cancellable: false,
      },
      async (progress) => {
        try {
          progress.report({ message: 'Fetching query execution metrics...' });

          logger.info(`Starting optimization for Query ID: ${queryId}`);

          const response = await this.llmGateway.optimizeByQueryId(queryId, options);

          progress.report({ message: 'Generating recommendations...' });

          // Show result in webview
          this.webviewProvider.showAnalysisResult(response);

          // Show success message with summary
          const recommendations = response.recommendations?.length || 0;
          const hasOptimizedSQL = !!response.optimizedSQL;

          let message = `Optimization complete for query ${queryId.substring(0, 8)}...`;
          if (recommendations > 0) {
            message += ` Found ${recommendations} recommendation${recommendations > 1 ? 's' : ''}.`;
          }
          if (hasOptimizedSQL) {
            message += ' Optimized SQL available.';
          }

          void vscode.window.showInformationMessage(message, 'View Details').then((action) => {
            if (action === 'View Details') {
              this.webviewProvider.show();
            }
          });

          // If we have optimized SQL, offer to open it in a new document
          if (response.optimizedSQL) {
            const openDoc = await vscode.window.showInformationMessage(
              'Optimized SQL generated. Open in new file?',
              'Open',
              'Copy to Clipboard',
              'Dismiss'
            );

            if (openDoc === 'Open') {
              const doc = await vscode.workspace.openTextDocument({
                language: 'sql',
                content: this.formatOptimizedSQL(response.optimizedSQL, queryId),
              });
              await vscode.window.showTextDocument(doc);
            } else if (openDoc === 'Copy to Clipboard') {
              await vscode.env.clipboard.writeText(response.optimizedSQL);
              void vscode.window.showInformationMessage('Optimized SQL copied to clipboard.');
            }
          }
        } catch (error) {
          logger.error('Query ID optimization failed', error);
          void vscode.window.showErrorMessage(
            `Optimization failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        }
      }
    );
  }

  /**
   * Format optimized SQL with header comment.
   */
  private formatOptimizedSQL(sql: string, queryId: string): string {
    const header = `-- Optimized SQL for Query ID: ${queryId}
-- Generated by EDW Copilot
-- Date: ${new Date().toISOString()}
--
-- Review the changes below and apply as needed.
-- Original query can be found in Snowflake Query History.

`;
    return header + sql;
  }
}
