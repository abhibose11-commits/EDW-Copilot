import * as vscode from 'vscode';
import { AnalyzeCommand } from './analyze';
import { OptimizeCommand } from './optimize';
import { OptimizeByQueryIdCommand } from './optimize-by-query-id';
import { FormatCommand } from './format';
import { ConnectCommand } from './connect';
import { ChatCommand } from './chat';
import { ExecuteCommand } from './execute';
import { QueryAnalyzer } from '../analysis/query-analyzer';
import { OptimizationEngine } from '../analysis/optimization-engine';
import { StandardsChecker } from '../standards/standards-checker';
import { SQLFluffRunner } from '../standards/sqlfluff-runner';
import { DiagnosticsProvider } from '../ui/diagnostics';
import { RecommendationsPanel } from '../ui/recommendations-panel';
import { AssistantWebviewProvider } from '../ui/assistant-webview';
import { LLMGateway } from '../llm/llm-gateway';
import { ConnectionManager } from '../connection/connection-manager';
import { QueryExecutor } from '../connection/query-executor';
import { TokenManager } from '../auth/token-manager';
import { AzureOAuthProvider } from '../auth/azure-oauth';
import { ConfigManager } from '../utils/config';
import { logger } from '../utils/logger';

export interface CommandDependencies {
  queryAnalyzer: QueryAnalyzer;
  optimizationEngine: OptimizationEngine;
  standardsChecker: StandardsChecker;
  sqlfluffRunner: SQLFluffRunner;
  diagnosticsProvider: DiagnosticsProvider;
  recommendationsPanel: RecommendationsPanel;
  webviewProvider: AssistantWebviewProvider;
  llmGateway: LLMGateway;
  connectionManager: ConnectionManager;
  queryExecutor: QueryExecutor;
  tokenManager: TokenManager;
  oauthProvider: AzureOAuthProvider;
  config: ConfigManager;
}

export function registerCommands(
  context: vscode.ExtensionContext,
  deps: CommandDependencies
): void {
  // Initialize command handlers
  const analyzeCommand = new AnalyzeCommand(
    deps.queryAnalyzer,
    deps.standardsChecker,
    deps.diagnosticsProvider,
    deps.recommendationsPanel,
    deps.llmGateway
  );

  const optimizeCommand = new OptimizeCommand(deps.optimizationEngine, deps.llmGateway);

  const formatCommand = new FormatCommand(deps.sqlfluffRunner, deps.standardsChecker);

  const connectCommand = new ConnectCommand(
    deps.connectionManager,
    deps.tokenManager,
    deps.oauthProvider,
    deps.config
  );

  const chatCommand = new ChatCommand(
    deps.llmGateway,
    deps.webviewProvider,
    deps.connectionManager
  );

  const executeCommand = new ExecuteCommand(deps.queryExecutor, deps.connectionManager);

  const optimizeByQueryIdCommand = new OptimizeByQueryIdCommand(
    deps.llmGateway,
    deps.webviewProvider,
    deps.connectionManager
  );

  // Register all commands
  const commands: Array<{ id: string; handler: (...args: unknown[]) => Promise<void> | void }> = [
    // Analysis commands
    {
      id: 'edwCopilot.analyzeQuery',
      handler: () => analyzeCommand.analyzeCurrentDocument({ showPanel: true }),
    },
    {
      id: 'edwCopilot.analyzeSelection',
      handler: () => analyzeCommand.analyzeSelection(),
    },

    // Optimization commands
    {
      id: 'edwCopilot.optimizeQuery',
      handler: () => optimizeCommand.optimizeCurrentDocument(),
    },
    {
      id: 'edwCopilot.optimizeSelection',
      handler: () => optimizeCommand.optimizeSelection(),
    },
    {
      id: 'edwCopilot.optimizeByQueryId',
      handler: () => optimizeByQueryIdCommand.executeFromPalette(),
    },

    // Format commands
    {
      id: 'edwCopilot.formatSQL',
      handler: () => formatCommand.formatCurrentDocument(),
    },
    {
      id: 'edwCopilot.formatSelection',
      handler: () => formatCommand.formatSelection(),
    },

    // Connection commands
    {
      id: 'edwCopilot.connect',
      handler: () => connectCommand.connect(),
    },
    {
      id: 'edwCopilot.disconnect',
      handler: () => connectCommand.disconnect(),
    },
    {
      id: 'edwCopilot.connectionStatus',
      handler: () => connectCommand.showConnectionStatus(),
    },
    {
      id: 'edwCopilot.selectDatabase',
      handler: () => connectCommand.selectDatabase(),
    },
    {
      id: 'edwCopilot.selectSchema',
      handler: () => connectCommand.selectSchema(),
    },
    {
      id: 'edwCopilot.selectWarehouse',
      handler: () => connectCommand.selectWarehouse(),
    },

    // Chat commands
    {
      id: 'edwCopilot.showAssistant',
      handler: () => chatCommand.showAssistant(),
    },
    {
      id: 'edwCopilot.askQuestion',
      handler: () => chatCommand.askQuestion(),
    },
    {
      id: 'edwCopilot.explainSQL',
      handler: () => chatCommand.explainSelection(),
    },
    {
      id: 'edwCopilot.generateSQL',
      handler: () => chatCommand.generateSQL(),
    },
    {
      id: 'edwCopilot.suggestFix',
      handler: () => chatCommand.suggestFix(),
    },

    // Execute commands
    {
      id: 'edwCopilot.executeQuery',
      handler: () => executeCommand.executeQuery(),
    },
    {
      id: 'edwCopilot.executeSelection',
      handler: () => executeCommand.executeSelectedQuery(),
    },
    {
      id: 'edwCopilot.executeAtCursor',
      handler: () => executeCommand.executeQueryAtCursor(),
    },

    // Refresh commands
    {
      id: 'edwCopilot.refreshRecommendations',
      handler: () => deps.recommendationsPanel.refresh(),
    },
    {
      id: 'edwCopilot.clearRecommendations',
      handler: () => deps.recommendationsPanel.clear(),
    },

    // Quick fix command (registered in code-actions but handler here)
    {
      id: 'edwCopilot.applyAllFixes',
      handler: async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          return;
        }
        await analyzeCommand.analyzeDocument(editor.document, { autoFix: true });
      },
    },
  ];

  // Register each command
  for (const cmd of commands) {
    const disposable = vscode.commands.registerCommand(cmd.id, async (...args: unknown[]) => {
      try {
        await cmd.handler(...args);
      } catch (error) {
        logger.error(`Command ${cmd.id} failed`, error);
        void vscode.window.showErrorMessage(
          `Command failed: ${error instanceof Error ? error.message : 'Unknown error'}`
        );
      }
    });

    context.subscriptions.push(disposable);
    logger.debug(`Registered command: ${cmd.id}`);
  }

  logger.info(`Registered ${commands.length} commands`);
}

export * from './types';
export { AnalyzeCommand } from './analyze';
export { OptimizeCommand } from './optimize';
export { OptimizeByQueryIdCommand } from './optimize-by-query-id';
export { FormatCommand } from './format';
export { ConnectCommand } from './connect';
export { ChatCommand } from './chat';
export { ExecuteCommand } from './execute';
