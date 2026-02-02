import * as vscode from 'vscode';
import { logger, initializeLogger } from './utils/logger';
import { configManager as config } from './utils/config';
import { StandardsChecker } from './standards/standards-checker';
import { RecommendationsPanel } from './ui/recommendations-panel';
import { DiagnosticsProvider } from './ui/diagnostics';
import { QueryAnalyzer } from './analysis/query-analyzer';
import { OptimizationEngine } from './analysis/optimization-engine';
import { Violation } from './standards/types';
import { Recommendation, LLMRequest, LLMResponse } from './llm/types';

// LLM Provider (Ollama only - no Snowflake connection needed)
import { OllamaProvider } from './llm/providers/ollama-provider';

// Simplified LLM Gateway (Ollama only - no Cortex/Snowflake)
class SimpleLLMGateway {
  private ollamaProvider: OllamaProvider;

  constructor(endpoint: string, model: string) {
    this.ollamaProvider = new OllamaProvider({ endpoint, model });
  }

  async isAvailable(): Promise<boolean> {
    try {
      return await this.ollamaProvider.isAvailable();
    } catch {
      return false;
    }
  }

  async execute(request: LLMRequest): Promise<LLMResponse> {
    const isAvailable = await this.ollamaProvider.isAvailable();
    if (!isAvailable) {
      throw new Error('Ollama is not available. Please ensure Ollama is running at ' +
        config.getLocalLlamaConfig().endpoint);
    }

    logger.info('Using Ollama provider for LLM request');
    return await this.ollamaProvider.execute(request);
  }

  // Convenience methods
  async analyze(sql: string): Promise<LLMResponse> {
    return this.execute({
      task: 'analysis',
      input: sql,
      sensitivity: 'internal',
    });
  }

  async optimize(sql: string): Promise<LLMResponse> {
    return this.execute({
      task: 'optimization',
      input: sql,
      sensitivity: 'internal',
    });
  }

  async explain(sql: string): Promise<LLMResponse> {
    return this.execute({
      task: 'explanation',
      input: sql,
      sensitivity: 'internal',
    });
  }

  async chat(message: string, sql?: string): Promise<LLMResponse> {
    const input = sql ? `${message}\n\nSQL:\n${sql}` : message;
    return this.execute({
      task: 'chat',
      input,
      sensitivity: 'internal',
    });
  }
}

// Helper function to convert Violations to Recommendations
function violationsToRecommendations(violations: Violation[]): Recommendation[] {
  return violations.map((v, index) => ({
    id: `${v.rule}-${index}`,
    type: 'standards' as const,
    severity: v.severity as 'info' | 'warning' | 'error',
    title: `${v.rule}: ${v.ruleName}`,
    description: v.message,
    suggestion: v.fix,
    lineNumber: v.line,
    endLineNumber: v.endLine,
    autoFix: v.fix ? {
      startLine: v.line || 0,
      endLine: v.endLine || v.line || 0,
      startColumn: v.column,
      endColumn: v.endColumn,
      replacement: v.fix,
      description: `Fix ${v.rule} violation`
    } : undefined
  }));
}

// Simple status bar (no connection manager)
class SimpleStatusBar implements vscode.Disposable {
  private statusItem: vscode.StatusBarItem;
  private isProcessing = false;

  constructor() {
    this.statusItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100
    );
    this.statusItem.text = '$(hubot) EDW Copilot';
    this.statusItem.tooltip = 'EDW Copilot - AI SQL Assistant';
    this.statusItem.command = 'edwCopilot.analyzeQuery';
  }

  show(): void {
    this.statusItem.show();
  }

  setProcessing(processing: boolean): void {
    this.isProcessing = processing;
    if (processing) {
      this.statusItem.text = '$(sync~spin) EDW Copilot';
      this.statusItem.tooltip = 'Processing...';
    } else {
      this.statusItem.text = '$(hubot) EDW Copilot';
      this.statusItem.tooltip = 'EDW Copilot - AI SQL Assistant';
    }
  }

  setProvider(provider: string): void {
    this.statusItem.text = `$(hubot) EDW: ${provider}`;
  }

  dispose(): void {
    this.statusItem.dispose();
  }
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  try {
    // Initialize logger first
    initializeLogger();
    logger.info('EDW Copilot (LLM Edition) is starting...');

    // Initialize LLM Gateway (Ollama only)
    const llamaConfig = config.getLocalLlamaConfig();
    const llmGateway = new SimpleLLMGateway(llamaConfig.endpoint, llamaConfig.model);
    logger.info(`LLM Gateway initialized (Ollama at ${llamaConfig.endpoint})`);

    // Check if Ollama is available
    const ollamaAvailable = await llmGateway.isAvailable();
    logger.info(`Ollama available: ${ollamaAvailable}`);

    // Initialize analysis components
    const queryAnalyzer = new QueryAnalyzer();
    const optimizationEngine = new OptimizationEngine();
    logger.info('Query analyzer and optimization engine initialized');

    // Initialize standards checker
    const standardsChecker = new StandardsChecker();
    logger.info('Standards checker initialized');

    // Initialize UI components
    const diagnosticsProvider = new DiagnosticsProvider();
    context.subscriptions.push({ dispose: () => diagnosticsProvider.dispose() });
    logger.info('Diagnostics provider initialized');

    const recommendationsPanel = new RecommendationsPanel();
    const recommendationsView = vscode.window.createTreeView('edwCopilot.recommendations', {
      treeDataProvider: recommendationsPanel,
      showCollapseAll: true,
    });
    context.subscriptions.push(recommendationsView);
    logger.info('Recommendations panel initialized');

    // Initialize simple status bar
    const statusBar = new SimpleStatusBar();
    context.subscriptions.push(statusBar);
    statusBar.show();
    logger.info('Status bar initialized');

    // Register analyze command
    const analyzeCommand = vscode.commands.registerCommand(
      'edwCopilot.analyzeQuery',
      async () => {
        logger.info('Analyze Query command triggered');

        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          vscode.window.showWarningMessage('EDW Copilot: No active editor');
          return;
        }

        const sql = editor.document.getText();
        logger.info(`Analyzing ${sql.length} characters of SQL`);

        try {
          // Phase 1: Run standards check
          statusBar.setProcessing(true);
          const violations = await standardsChecker.checkSQL(sql, editor.document.fileName);
          logger.info(`Found ${violations.length} violations`);

          // Update diagnostics (inline squiggly lines)
          diagnosticsProvider.update(editor.document, violations);

          // Convert violations to recommendations
          const standardsRecommendations = violationsToRecommendations(violations);

          // Phase 2: Run LLM analysis (if Ollama available)
          let llmRecommendations: Recommendation[] = [];
          try {
            logger.info('Running LLM analysis...');
            const llmResponse = await llmGateway.analyze(sql);
            logger.info(`LLM analysis complete using ${llmResponse.provider}`);
            statusBar.setProvider(llmResponse.provider);

            // Parse LLM recommendations from response
            if (llmResponse.recommendations) {
              llmRecommendations = llmResponse.recommendations;
            }
          } catch (llmError) {
            logger.warn('LLM analysis skipped (Ollama not available)', llmError);
          }

          // Combine all recommendations
          const allRecommendations = [...standardsRecommendations, ...llmRecommendations];
          recommendationsPanel.setRecommendations(allRecommendations);
          statusBar.setProcessing(false);

          // Show summary
          if (allRecommendations.length === 0) {
            vscode.window.showInformationMessage(
              `EDW Copilot: ✓ No issues found! (${sql.length} chars analyzed)`
            );
          } else {
            const standardsCount = standardsRecommendations.length;
            const llmCount = llmRecommendations.length;
            vscode.window.showWarningMessage(
              `EDW Copilot: Found ${standardsCount} standards violation(s) + ${llmCount} LLM suggestion(s). Check sidebar.`
            );

            // Log details
            violations.forEach(v => {
              logger.info(`  ${v.rule} at line ${v.line}: ${v.message}`);
            });
          }
        } catch (error) {
          statusBar.setProcessing(false);
          logger.error('Analysis failed', error);
          vscode.window.showErrorMessage(
            `EDW Copilot: Analysis failed - ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    );

    context.subscriptions.push(analyzeCommand);

    // Register other commands
    context.subscriptions.push(
      vscode.commands.registerCommand('edwCopilot.analyzeSelection', async () => {
        logger.info('Analyze Selection command triggered');
        vscode.window.showInformationMessage('EDW Copilot: Analyze Selection (placeholder)');
      })
    );

    context.subscriptions.push(
      vscode.commands.registerCommand('edwCopilot.optimizeQuery', async () => {
        logger.info('Optimize Query command triggered');

        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          vscode.window.showWarningMessage('EDW Copilot: No active editor');
          return;
        }

        const sql = editor.document.getText();

        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: 'Optimizing SQL with AI...',
            cancellable: false,
          },
          async () => {
            try {
              statusBar.setProcessing(true);

              // Use LLM for optimization
              const response = await llmGateway.optimize(sql);
              statusBar.setProvider(response.provider);
              statusBar.setProcessing(false);

              logger.info(`Optimization complete using ${response.provider}`);

              // Show optimization results
              if (response.recommendations && response.recommendations.length > 0) {
                recommendationsPanel.setRecommendations(response.recommendations);
                vscode.window.showInformationMessage(
                  `EDW Copilot: Found ${response.recommendations.length} optimization(s). Check sidebar.`
                );
              }

              // Try to extract optimized SQL from output
              const sqlMatch = response.output.match(/```sql\n?([\s\S]*?)```/);
              const optimizedSql = sqlMatch ? sqlMatch[1].trim() : null;

              if (optimizedSql && optimizedSql !== sql) {
                const action = await vscode.window.showInformationMessage(
                  'Optimized SQL generated. What would you like to do?',
                  'Show diff',
                  'Replace current',
                  'View in new file',
                  'Cancel'
                );

                if (action === 'Show diff') {
                  const originalDoc = await vscode.workspace.openTextDocument({
                    content: sql,
                    language: 'sql',
                  });
                  const optimizedDoc = await vscode.workspace.openTextDocument({
                    content: optimizedSql,
                    language: 'sql',
                  });
                  await vscode.commands.executeCommand(
                    'vscode.diff',
                    originalDoc.uri,
                    optimizedDoc.uri,
                    'Original ↔ Optimized'
                  );
                } else if (action === 'Replace current') {
                  const edit = new vscode.WorkspaceEdit();
                  const fullRange = new vscode.Range(
                    editor.document.positionAt(0),
                    editor.document.positionAt(sql.length)
                  );
                  edit.replace(editor.document.uri, fullRange, optimizedSql);
                  await vscode.workspace.applyEdit(edit);
                  vscode.window.showInformationMessage('SQL optimized!');
                } else if (action === 'View in new file') {
                  const doc = await vscode.workspace.openTextDocument({
                    content: `-- Optimized SQL\n${optimizedSql}\n\n-- Original\n-- ${sql.split('\n').join('\n-- ')}`,
                    language: 'sql',
                  });
                  await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
                }
              } else {
                vscode.window.showInformationMessage(
                  `EDW Copilot: ${response.output.substring(0, 200) || 'No optimizations suggested'}...`
                );
              }
            } catch (error) {
              statusBar.setProcessing(false);
              logger.error('Optimization failed', error);
              vscode.window.showErrorMessage(
                `EDW Copilot: Optimization failed - ${error instanceof Error ? error.message : String(error)}`
              );
            }
          }
        );
      })
    );

    context.subscriptions.push(
      vscode.commands.registerCommand('edwCopilot.formatSQL', async () => {
        logger.info('Format SQL command triggered');
        vscode.window.showInformationMessage('EDW Copilot: Format SQL (placeholder)');
      })
    );

    // Add command to clear recommendations
    context.subscriptions.push(
      vscode.commands.registerCommand('edwCopilot.clearRecommendations', () => {
        recommendationsPanel.clear();
        vscode.window.showInformationMessage('EDW Copilot: Recommendations cleared');
      })
    );

    // Add explainSQL command
    context.subscriptions.push(
      vscode.commands.registerCommand('edwCopilot.explainSQL', async () => {
        logger.info('Explain SQL command triggered');

        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          vscode.window.showWarningMessage('EDW Copilot: No active editor');
          return;
        }

        const selection = editor.selection;
        const sql = selection.isEmpty
          ? editor.document.getText()
          : editor.document.getText(selection);

        if (!sql.trim()) {
          vscode.window.showWarningMessage('EDW Copilot: No SQL to explain');
          return;
        }

        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: 'Explaining SQL...',
            cancellable: false,
          },
          async () => {
            try {
              statusBar.setProcessing(true);
              const response = await llmGateway.explain(sql);
              statusBar.setProvider(response.provider);
              statusBar.setProcessing(false);

              // Show explanation in a new document
              const doc = await vscode.workspace.openTextDocument({
                content: `# SQL Explanation\n\n${response.output}\n\n---\n\n## Original SQL\n\n\`\`\`sql\n${sql}\n\`\`\``,
                language: 'markdown',
              });
              await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);

              logger.info(`Explanation generated using ${response.provider}`);
            } catch (error) {
              statusBar.setProcessing(false);
              logger.error('Explain failed', error);
              vscode.window.showErrorMessage(
                `EDW Copilot: Explain failed - ${error instanceof Error ? error.message : String(error)}`
              );
            }
          }
        );
      })
    );

    // Add chat/ask question command
    context.subscriptions.push(
      vscode.commands.registerCommand('edwCopilot.askQuestion', async () => {
        logger.info('Ask Question command triggered');

        const question = await vscode.window.showInputBox({
          prompt: 'Ask EDW Copilot a question about SQL or Snowflake',
          placeHolder: 'e.g., How do I use window functions in Snowflake?',
          ignoreFocusOut: true,
        });

        if (!question) {
          return;
        }

        // Get current SQL context if available
        const editor = vscode.window.activeTextEditor;
        let sqlContext = '';
        if (editor && (editor.document.languageId === 'sql' || editor.document.fileName.endsWith('.sql'))) {
          const selection = editor.selection;
          sqlContext = selection.isEmpty
            ? editor.document.getText()
            : editor.document.getText(selection);
        }

        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: 'Thinking...',
            cancellable: false,
          },
          async () => {
            try {
              statusBar.setProcessing(true);
              const response = await llmGateway.chat(question, sqlContext || undefined);
              statusBar.setProvider(response.provider);
              statusBar.setProcessing(false);

              // Show response in a new markdown document
              const doc = await vscode.workspace.openTextDocument({
                content: `# ${question}\n\n${response.output}${sqlContext ? `\n\n---\n\n## Context SQL\n\n\`\`\`sql\n${sqlContext}\n\`\`\`` : ''}`,
                language: 'markdown',
              });
              await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);

              logger.info(`Chat response generated using ${response.provider}`);
            } catch (error) {
              statusBar.setProcessing(false);
              logger.error('Chat failed', error);
              vscode.window.showErrorMessage(
                `EDW Copilot: Chat failed - ${error instanceof Error ? error.message : String(error)}`
              );
            }
          }
        );
      })
    );

    // Placeholder commands for Snowflake connection (not implemented in this version)
    context.subscriptions.push(
      vscode.commands.registerCommand('edwCopilot.connect', async () => {
        vscode.window.showInformationMessage(
          'EDW Copilot: Snowflake connection not available in this version. Using local Ollama for AI features.'
        );
      })
    );

    context.subscriptions.push(
      vscode.commands.registerCommand('edwCopilot.disconnect', async () => {
        vscode.window.showInformationMessage('EDW Copilot: No active Snowflake connection.');
      })
    );

    logger.info('EDW Copilot activated successfully');

    const ollamaStatus = ollamaAvailable
      ? '(Ollama connected)'
      : '(Ollama not available - standards checking only)';

    vscode.window.showInformationMessage(`EDW Copilot is ready! ${ollamaStatus}`);
  } catch (error) {
    logger.error('Failed to activate EDW Copilot', error);
    vscode.window.showErrorMessage(
      `EDW Copilot activation failed: ${error instanceof Error ? error.message : String(error)}`
    );
    throw error;
  }
}

export function deactivate(): void {
  logger.info('EDW Copilot is deactivating...');
}
