import * as vscode from 'vscode';

// Utils
import { logger, initializeLogger } from './utils/logger';
import { configManager as config } from './utils/config';

// Authentication
import { SecretStorage } from './auth/secret-storage';
import { TokenManager } from './auth/token-manager';
import { AzureOAuthProvider } from './auth/azure-oauth';

// Connection
import { ConnectionManager } from './connection/connection-manager';
import { QueryExecutor } from './connection/query-executor';

// LLM
import { LLMGateway } from './llm/llm-gateway';

// Analysis
import { QueryAnalyzer } from './analysis/query-analyzer';
import { OptimizationEngine } from './analysis/optimization-engine';

// Standards
import { StandardsChecker } from './standards/standards-checker';
import { SQLFluffRunner } from './standards/sqlfluff-runner';

// UI
import { AssistantWebviewProvider } from './ui/assistant-webview';
import { RecommendationsPanel } from './ui/recommendations-panel';
import { StatusBarManager } from './ui/status-bar';
import { DiagnosticsProvider } from './ui/diagnostics';
import { SQLCompletionProvider } from './ui/completion-provider';
import { SQLHoverProvider } from './ui/hover-provider';
import { registerCodeActions } from './ui/code-actions';

// Commands
import { registerCommands, CommandDependencies } from './commands';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  try {
    // Initialize logger first
    initializeLogger();
    logger.info('EDW Copilot is starting...');

    // Initialize authentication components
    const secretStorage = new SecretStorage(context.secrets);
    const oauthProvider = new AzureOAuthProvider(context);

    // Get OAuth config for token manager
    const oauthConfig = {
      clientId: config.getOAuthConfig().clientId || '',
      tokenEndpoint: config.getOAuthConfig().tokenEndpoint || '',
      scope: config.getOAuthConfig().scope || '',
    };
    const tokenManager = new TokenManager(secretStorage, oauthConfig, context.globalState);

    // Initialize Snowflake connection components
    const connectionManager = new ConnectionManager(context, oauthProvider);
    const queryExecutor = new QueryExecutor(connectionManager);

    // Initialize LLM Gateway
    const llmGateway = new LLMGateway({
      connectionManager,
      secretStorage,
    });

    // Initialize analysis components
    const queryAnalyzer = new QueryAnalyzer();
    const optimizationEngine = new OptimizationEngine();

    // Initialize standards components
    const sqlfluffRunner = new SQLFluffRunner();
    const standardsChecker = new StandardsChecker();

    // Initialize UI components
    const diagnosticsProvider = new DiagnosticsProvider();
    context.subscriptions.push({ dispose: () => diagnosticsProvider.dispose() });

    const recommendationsPanel = new RecommendationsPanel();
    const recommendationsView = vscode.window.createTreeView('edwCopilot.recommendations', {
      treeDataProvider: recommendationsPanel,
      showCollapseAll: true,
    });
    context.subscriptions.push(recommendationsView);

    const webviewProvider = new AssistantWebviewProvider(
      context.extensionUri,
      llmGateway,
      connectionManager
    );
    context.subscriptions.push(
      vscode.window.registerWebviewViewProvider('edwCopilot.assistant', webviewProvider)
    );

    const statusBar = new StatusBarManager(connectionManager);
    context.subscriptions.push(statusBar);

    // Register code actions
    registerCodeActions(context, standardsChecker);

    // Register completion provider
    const completionProvider = new SQLCompletionProvider(connectionManager);
    context.subscriptions.push(
      vscode.languages.registerCompletionItemProvider(
        ['sql', 'snowflake-sql'],
        completionProvider,
        '.', // Trigger on dot
        ' ' // Trigger on space
      )
    );

    // Register hover provider
    const hoverProvider = new SQLHoverProvider();
    context.subscriptions.push(
      vscode.languages.registerHoverProvider(['sql', 'snowflake-sql'], hoverProvider)
    );

    // Register commands
    const commandDeps: CommandDependencies = {
      queryAnalyzer,
      optimizationEngine,
      standardsChecker,
      sqlfluffRunner,
      diagnosticsProvider,
      recommendationsPanel,
      webviewProvider,
      llmGateway,
      connectionManager,
      queryExecutor,
      tokenManager,
      oauthProvider,
      config,
    };

    registerCommands(context, commandDeps);

    // Set up document change listeners for real-time analysis
    setupDocumentListeners(context, diagnosticsProvider, standardsChecker);

    // Set up connection status listener
    connectionManager.onConnectionChange(isConnected => {
      statusBar.update();
      if (isConnected) {
        void vscode.window.showInformationMessage('Connected to Snowflake');
      }
    });

    // Show welcome message on first activation
    const hasShownWelcome = context.globalState.get<boolean>('hasShownWelcome', false);
    if (!hasShownWelcome) {
      showWelcomeMessage();
      await context.globalState.update('hasShownWelcome', true);
    }

    logger.info('EDW Copilot activated successfully');

    // Show status bar item
    statusBar.show();
  } catch (error) {
    logger.error('Failed to activate EDW Copilot', error);
    void vscode.window.showErrorMessage(
      `EDW Copilot failed to activate: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
    throw error;
  }
}

export function deactivate(): void {
  logger.info('EDW Copilot is deactivating...');
}

function setupDocumentListeners(
  context: vscode.ExtensionContext,
  diagnosticsProvider: DiagnosticsProvider,
  standardsChecker: StandardsChecker
): void {
  // Debounce timer
  let analysisTimer: NodeJS.Timeout | undefined;

  // Analyze on document change
  const changeListener = vscode.workspace.onDidChangeTextDocument(event => {
    const document = event.document;
    if (!isSqlDocument(document)) {
      return;
    }

    // Clear previous timer
    if (analysisTimer) {
      clearTimeout(analysisTimer);
    }

    // Debounce analysis
    analysisTimer = setTimeout(async () => {
      try {
        const violations = await standardsChecker.checkSQL(
          document.getText(),
          document.fileName
        );
        diagnosticsProvider.update(document, violations);
      } catch (error) {
        logger.debug('Document analysis failed', error);
      }
    }, 1000); // 1 second debounce
  });

  context.subscriptions.push(changeListener);

  // Analyze on document open
  const openListener = vscode.workspace.onDidOpenTextDocument(async document => {
    if (!isSqlDocument(document)) {
      return;
    }

    try {
      const violations = await standardsChecker.checkSQL(
        document.getText(),
        document.fileName
      );
      diagnosticsProvider.update(document, violations);
    } catch (error) {
      logger.debug('Document analysis failed', error);
    }
  });

  context.subscriptions.push(openListener);

  // Clear diagnostics on document close
  const closeListener = vscode.workspace.onDidCloseTextDocument(document => {
    if (isSqlDocument(document)) {
      diagnosticsProvider.clear(document);
    }
  });

  context.subscriptions.push(closeListener);

  // Analyze all currently open SQL documents
  for (const document of vscode.workspace.textDocuments) {
    if (isSqlDocument(document)) {
      void standardsChecker.checkSQL(document.getText(), document.fileName).then(violations => {
        diagnosticsProvider.update(document, violations);
      });
    }
  }
}

function isSqlDocument(document: vscode.TextDocument): boolean {
  return (
    document.languageId === 'sql' ||
    document.languageId === 'snowflake-sql' ||
    document.fileName.endsWith('.sql')
  );
}

function showWelcomeMessage(): void {
  void vscode.window
    .showInformationMessage(
      'Welcome to EDW Copilot! Your AI-powered SQL assistant for Snowflake.',
      'Connect to Snowflake',
      'Open Assistant',
      'Learn More'
    )
    .then(action => {
      switch (action) {
        case 'Connect to Snowflake':
          void vscode.commands.executeCommand('edwCopilot.connect');
          break;
        case 'Open Assistant':
          void vscode.commands.executeCommand('edwCopilot.showAssistant');
          break;
        case 'Learn More':
          void vscode.env.openExternal(
            vscode.Uri.parse('https://github.com/honeywell/edw-copilot')
          );
          break;
      }
    });
}
