import * as vscode from 'vscode';
import { LLMGateway } from '../llm/llm-gateway';
import { LLMResponse } from '../llm/types';
import { ConnectionManager } from '../connection/connection-manager';
import { AssistantMessage, WebviewMessage, WebviewResponse } from './types';
import { logger } from '../utils/logger';
import { errorHandler } from '../utils/error-handler';

export class AssistantWebviewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'edwCopilot.assistant';

  private view?: vscode.WebviewView;
  private extensionUri: vscode.Uri;
  private llmGateway: LLMGateway;
  private connectionManager: ConnectionManager;
  private messages: AssistantMessage[] = [];
  private isProcessing = false;

  constructor(
    extensionUri: vscode.Uri,
    llmGateway: LLMGateway,
    connectionManager: ConnectionManager
  ) {
    this.extensionUri = extensionUri;
    this.llmGateway = llmGateway;
    this.connectionManager = connectionManager;
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    context: vscode.WebviewViewResolveContext,
    token: vscode.CancellationToken
  ): void {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri],
    };

    webviewView.webview.html = this.getHtmlContent(webviewView.webview);

    // Handle messages from webview
    webviewView.webview.onDidReceiveMessage(
      async (message: WebviewMessage) => {
        await this.handleMessage(message);
      }
    );

    // Send initial state
    this.sendStatus();
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    console.log('[EDW Copilot] Received message:', message.type);
    try {
      switch (message.type) {
        case 'chat':
          await this.handleChatMessage(message.payload as string, message.requestId);
          break;
        case 'analyze':
          void vscode.window.showInformationMessage('Analyzing... (Open a SQL file first)');
          await this.handleAnalyze(message.requestId);
          break;
        case 'optimize':
          void vscode.window.showInformationMessage('Optimizing... (Open a SQL file first)');
          await this.handleOptimize(message.requestId);
          break;
        case 'getStatus':
          this.sendStatus();
          break;
        case 'clearChat':
          this.messages = [];
          this.sendResponse({ type: 'result', payload: { cleared: true }, success: true });
          void vscode.window.showInformationMessage('Chat cleared');
          break;
        case 'copyCode':
          await vscode.env.clipboard.writeText(message.payload as string);
          break;
        case 'insertCode':
          await this.insertCodeAtCursor(message.payload as string);
          break;
        case 'connect':
          console.log('[EDW Copilot] Connect button clicked');
          void vscode.window.showInformationMessage('Opening Snowflake connection dialog...');
          await vscode.commands.executeCommand('edwCopilot.connect');
          break;
        case 'optimizeByQueryId':
          await this.handleOptimizeByQueryId(
            message.payload as { queryId: string; includeLineage: boolean; aggressive: boolean },
            message.requestId
          );
          break;
        default:
          console.log('[EDW Copilot] Unknown message type:', message.type);
      }
    } catch (error) {
      console.error('[EDW Copilot] Error handling message:', error);
      errorHandler.handleSilent(error, 'WebviewMessage');
      void vscode.window.showErrorMessage(`Error: ${error instanceof Error ? error.message : 'Unknown error'}`);
      this.sendResponse({
        type: 'error',
        payload: { message: error instanceof Error ? error.message : 'Unknown error' },
        requestId: message.requestId,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  private async handleChatMessage(content: string, requestId?: string): Promise<void> {
    // Add user message
    const userMessage: AssistantMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content,
      timestamp: new Date(),
    };
    this.messages.push(userMessage);
    this.sendResponse({
      type: 'chatResponse',
      payload: { message: userMessage },
      requestId,
      success: true,
    });

    // Process with LLM
    this.isProcessing = true;
    this.sendStatus();

    try {
      const response = await this.llmGateway.execute({
        task: 'chat',
        input: content,
        sensitivity: 'internal',
        context: this.buildContext(),
      });

      const assistantMessage: AssistantMessage = {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        content: response.output,
        timestamp: new Date(),
        metadata: {
          provider: response.provider,
          cached: response.cached,
          latencyMs: response.latencyMs,
        },
      };
      this.messages.push(assistantMessage);

      this.sendResponse({
        type: 'chatResponse',
        payload: { message: assistantMessage, recommendations: response.recommendations },
        requestId,
        success: true,
      });
    } catch (error) {
      const errorMessage: AssistantMessage = {
        id: `msg-${Date.now()}`,
        role: 'error',
        content: error instanceof Error ? error.message : 'An error occurred',
        timestamp: new Date(),
      };
      this.messages.push(errorMessage);

      this.sendResponse({
        type: 'chatResponse',
        payload: { message: errorMessage },
        requestId,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      this.isProcessing = false;
      this.sendStatus();
    }
  }

  private async handleAnalyze(requestId?: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      this.sendResponse({
        type: 'error',
        payload: { message: 'No active SQL file' },
        requestId,
        success: false,
      });
      return;
    }

    const sql = editor.document.getText();
    await this.handleChatMessage(`Analyze this SQL query:\n\`\`\`sql\n${sql}\n\`\`\``, requestId);
  }

  private async handleOptimize(requestId?: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      this.sendResponse({
        type: 'error',
        payload: { message: 'No active SQL file' },
        requestId,
        success: false,
      });
      return;
    }

    const sql = editor.document.getText();
    await this.handleChatMessage(`Optimize this SQL query for better performance:\n\`\`\`sql\n${sql}\n\`\`\``, requestId);
  }

  private async handleOptimizeByQueryId(
    payload: { queryId: string; includeLineage: boolean; aggressive: boolean },
    requestId?: string
  ): Promise<void> {
    if (!this.connectionManager.isConnected()) {
      this.sendResponse({
        type: 'error',
        payload: { message: 'Not connected to Snowflake. Please connect first.' },
        requestId,
        success: false,
        error: 'Not connected to Snowflake',
      });
      return;
    }

    this.isProcessing = true;
    this.sendStatus();

    try {
      logger.info(`Optimizing query by ID: ${payload.queryId}`);

      const response = await this.llmGateway.optimizeByQueryId(payload.queryId, {
        aggressive: payload.aggressive,
        includeLineage: payload.includeLineage,
      });

      const assistantMessage: AssistantMessage = {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        content: this.formatOptimizationResponse(response),
        timestamp: new Date(),
        metadata: {
          provider: response.provider,
          cached: response.cached,
          latencyMs: response.latencyMs,
        },
      };
      this.messages.push(assistantMessage);

      this.sendResponse({
        type: 'chatResponse',
        payload: {
          message: assistantMessage,
          recommendations: response.recommendations,
        },
        requestId,
        success: true,
      });
    } catch (error) {
      logger.error('Query ID optimization failed', error);
      const errorMessage: AssistantMessage = {
        id: `msg-${Date.now()}`,
        role: 'error',
        content: error instanceof Error ? error.message : 'Optimization failed',
        timestamp: new Date(),
      };
      this.messages.push(errorMessage);

      this.sendResponse({
        type: 'chatResponse',
        payload: { message: errorMessage },
        requestId,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      this.isProcessing = false;
      this.sendStatus();
    }
  }

  private formatOptimizationResponse(response: LLMResponse & { optimizedSQL?: string; originalSQL?: string }): string {
    let content = response.output;

    if (response.optimizedSQL) {
      content += '\n\n---\n\n**Optimized SQL:**\n```sql\n' + response.optimizedSQL + '\n```';
    }

    return content;
  }

  private buildContext(): string {
    const connectionState = this.connectionManager.getConnectionState();
    const parts: string[] = [];

    if (connectionState.isConnected) {
      parts.push(`Connected to Snowflake: ${connectionState.database}.${connectionState.schema}`);
    }

    // Add recent messages for context
    const recentMessages = this.messages.slice(-5);
    if (recentMessages.length > 0) {
      parts.push('Recent conversation:');
      for (const msg of recentMessages) {
        parts.push(`${msg.role}: ${msg.content.substring(0, 200)}...`);
      }
    }

    return parts.join('\n');
  }

  private async insertCodeAtCursor(code: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      return;
    }

    await editor.edit(editBuilder => {
      editBuilder.insert(editor.selection.active, code);
    });
  }

  private sendStatus(): void {
    this.sendResponse({
      type: 'status',
      payload: {
        isConnected: this.connectionManager.isConnected(),
        isProcessing: this.isProcessing,
        connectionState: this.connectionManager.getConnectionState(),
        messageCount: this.messages.length,
      },
      success: true,
    });
  }

  private sendResponse(response: WebviewResponse): void {
    if (this.view) {
      void this.view.webview.postMessage(response);
    }
  }

  show(): void {
    if (this.view) {
      this.view.show(true);
    }
  }

  addMessage(message: { role: string; content: string; timestamp: Date; metadata?: unknown }): void {
    const assistantMessage: AssistantMessage = {
      id: `msg-${Date.now()}`,
      role: message.role as 'user' | 'assistant' | 'error',
      content: message.content,
      timestamp: message.timestamp,
      metadata: message.metadata as AssistantMessage['metadata'],
    };
    this.messages.push(assistantMessage);

    this.sendResponse({
      type: 'chatResponse',
      payload: { message: assistantMessage },
      success: true,
    });
  }

  showAnalysisResult(response: LLMResponse): void {
    const message: AssistantMessage = {
      id: `msg-${Date.now()}`,
      role: 'assistant',
      content: response.output,
      timestamp: new Date(),
      metadata: {
        provider: response.provider,
        cached: response.cached,
        latencyMs: response.latencyMs,
      },
    };
    this.messages.push(message);

    this.sendResponse({
      type: 'analysisComplete',
      payload: {
        message,
        recommendations: response.recommendations,
      },
      success: true,
    });

    this.show();
  }

  showSynthesizedResult(result: { summary: string; recommendations: unknown[] }): void {
    const message: AssistantMessage = {
      id: `msg-${Date.now()}`,
      role: 'assistant',
      content: result.summary,
      timestamp: new Date(),
    };
    this.messages.push(message);

    this.sendResponse({
      type: 'analysisComplete',
      payload: {
        message,
        recommendations: result.recommendations,
      },
      success: true,
    });

    this.show();
  }

  private getHtmlContent(webview: vscode.Webview): string {
    const nonce = this.getNonce();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <title>EDW Copilot</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      padding: 0;
      height: 100vh;
      display: flex;
      flex-direction: column;
    }
    .header {
      padding: 12px;
      border-bottom: 1px solid var(--vscode-panel-border);
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .header h2 {
      font-size: 14px;
      font-weight: 600;
    }
    .status-indicator {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--vscode-testing-iconFailed);
    }
    .status-indicator.connected {
      background: var(--vscode-testing-iconPassed);
    }
    .messages {
      flex: 1;
      overflow-y: auto;
      padding: 12px;
    }
    .message {
      margin-bottom: 16px;
      padding: 12px;
      border-radius: 8px;
      max-width: 95%;
    }
    .message.user {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      margin-left: auto;
    }
    .message.assistant {
      background: var(--vscode-editor-inactiveSelectionBackground);
    }
    .message.error {
      background: var(--vscode-inputValidation-errorBackground);
      border: 1px solid var(--vscode-inputValidation-errorBorder);
    }
    .message-meta {
      font-size: 11px;
      opacity: 0.7;
      margin-top: 8px;
    }
    .input-area {
      padding: 12px;
      border-top: 1px solid var(--vscode-panel-border);
      display: flex;
      gap: 8px;
    }
    .input-area textarea {
      flex: 1;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border);
      border-radius: 4px;
      padding: 8px;
      resize: none;
      font-family: inherit;
      font-size: inherit;
    }
    .input-area textarea:focus {
      outline: 1px solid var(--vscode-focusBorder);
    }
    .input-area button {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      border-radius: 4px;
      padding: 8px 16px;
      cursor: pointer;
    }
    .input-area button:hover {
      background: var(--vscode-button-hoverBackground);
    }
    .input-area button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .quick-actions {
      padding: 8px 12px;
      display: flex;
      gap: 8px;
      border-top: 1px solid var(--vscode-panel-border);
    }
    .quick-action {
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: none;
      border-radius: 4px;
      padding: 6px 12px;
      cursor: pointer;
      font-size: 12px;
    }
    .quick-action:hover {
      background: var(--vscode-button-secondaryHoverBackground);
    }
    pre {
      background: var(--vscode-textBlockQuote-background);
      padding: 8px;
      border-radius: 4px;
      overflow-x: auto;
      margin: 8px 0;
    }
    code {
      font-family: var(--vscode-editor-font-family);
      font-size: var(--vscode-editor-font-size);
    }
    .loading {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px;
    }
    .spinner {
      width: 16px;
      height: 16px;
      border: 2px solid var(--vscode-progressBar-background);
      border-top-color: transparent;
      border-radius: 50%;
      animation: spin 1s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    .query-id-section {
      padding: 12px;
      border-top: 1px solid var(--vscode-panel-border);
      background: var(--vscode-sideBar-background);
    }
    .section-header {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      margin-bottom: 8px;
      color: var(--vscode-foreground);
      opacity: 0.8;
    }
    .query-id-input-group {
      display: flex;
      gap: 4px;
    }
    .query-id-input-group input {
      flex: 1;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border);
      border-radius: 4px;
      padding: 6px 8px;
      font-family: var(--vscode-editor-font-family);
      font-size: 11px;
    }
    .query-id-input-group input:focus {
      outline: 1px solid var(--vscode-focusBorder);
    }
    .query-id-input-group input.error {
      border-color: var(--vscode-inputValidation-errorBorder);
    }
    .icon-button {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      border-radius: 4px;
      padding: 6px 10px;
      cursor: pointer;
      font-size: 12px;
    }
    .icon-button:hover {
      background: var(--vscode-button-hoverBackground);
    }
    .icon-button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .error-text {
      color: var(--vscode-errorForeground);
      font-size: 10px;
      margin-top: 4px;
    }
    .query-id-options {
      display: flex;
      gap: 12px;
      margin-top: 8px;
      font-size: 11px;
    }
    .query-id-options label {
      display: flex;
      align-items: center;
      gap: 4px;
      cursor: pointer;
      opacity: 0.9;
    }
    .query-id-options input[type="checkbox"] {
      accent-color: var(--vscode-button-background);
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="status-indicator" id="statusIndicator"></div>
    <h2>EDW Copilot</h2>
  </div>

  <div class="messages" id="messages">
    <div class="message assistant">
      <p>Hello! I'm your EDW Copilot assistant. I can help you with:</p>
      <ul style="margin: 8px 0 0 16px;">
        <li>Analyzing SQL queries for performance issues</li>
        <li>Optimizing your Snowflake SQL</li>
        <li>Checking Honeywell standards compliance</li>
        <li>Explaining complex queries</li>
      </ul>
      <p style="margin-top: 8px;">How can I help you today?</p>
    </div>
  </div>

  <div id="loadingIndicator" class="loading" style="display: none;">
    <div class="spinner"></div>
    <span>Processing...</span>
  </div>

  <div class="quick-actions">
    <button class="quick-action" id="connectBtn">Connect</button>
    <button class="quick-action" id="analyzeBtn">Analyze</button>
    <button class="quick-action" id="optimizeBtn">Optimize</button>
    <button class="quick-action" id="clearBtn">Clear</button>
  </div>

  <div class="query-id-section">
    <div class="section-header">
      <span>Optimize by Query ID</span>
    </div>
    <div class="query-id-input-group">
      <input
        type="text"
        id="queryIdInput"
        placeholder="Enter Query ID (UUID)"
      />
      <button id="optimizeByQueryIdBtn" class="icon-button" title="Optimize">Go</button>
    </div>
    <div id="queryIdError" class="error-text" style="display: none;"></div>
    <div class="query-id-options">
      <label title="Include data lineage from ACCESS_HISTORY">
        <input type="checkbox" id="includeLineageCheck" checked />
        Lineage
      </label>
      <label title="Enable aggressive query rewrites">
        <input type="checkbox" id="aggressiveOptCheck" />
        Aggressive
      </label>
    </div>
  </div>

  <div class="input-area">
    <textarea id="messageInput" rows="2" placeholder="Ask me about your SQL..."></textarea>
    <button id="sendBtn">Send</button>
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const messagesEl = document.getElementById('messages');
    const inputEl = document.getElementById('messageInput');
    const sendBtn = document.getElementById('sendBtn');
    const loadingEl = document.getElementById('loadingIndicator');
    const statusEl = document.getElementById('statusIndicator');

    let isProcessing = false;

    function sendMessage() {
      const message = inputEl.value.trim();
      if (!message || isProcessing) return;

      vscode.postMessage({ type: 'chat', payload: message, requestId: Date.now().toString() });
      inputEl.value = '';
    }

    function analyzeCurrentFile() {
      console.log('Analyze button clicked');
      if (isProcessing) return;
      addMessage({ role: 'user', content: 'Analyzing current file...' });
      setProcessing(true);
      vscode.postMessage({ type: 'analyze', requestId: Date.now().toString() });
    }

    function optimizeCurrentFile() {
      console.log('Optimize button clicked');
      if (isProcessing) return;
      addMessage({ role: 'user', content: 'Optimizing current file...' });
      setProcessing(true);
      vscode.postMessage({ type: 'optimize', requestId: Date.now().toString() });
    }

    function clearChat() {
      console.log('Clear button clicked');
      vscode.postMessage({ type: 'clearChat' });
      messagesEl.innerHTML = '<div class="message assistant"><p>Chat cleared. How can I help you?</p></div>';
    }

    function connectToSnowflake() {
      console.log('Connect button clicked');
      addMessage({ role: 'user', content: 'Connecting to Snowflake...' });
      vscode.postMessage({ type: 'connect' });
    }

    // Query ID optimization
    const queryIdInput = document.getElementById('queryIdInput');
    const optimizeByQueryIdBtn = document.getElementById('optimizeByQueryIdBtn');
    const queryIdError = document.getElementById('queryIdError');
    const includeLineageCheck = document.getElementById('includeLineageCheck');
    const aggressiveOptCheck = document.getElementById('aggressiveOptCheck');

    const QUERY_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    function validateQueryId(value) {
      return QUERY_ID_REGEX.test(value.trim());
    }

    function showQueryIdError(message) {
      queryIdError.textContent = message;
      queryIdError.style.display = 'block';
      queryIdInput.classList.add('error');
    }

    function hideQueryIdError() {
      queryIdError.style.display = 'none';
      queryIdInput.classList.remove('error');
    }

    function optimizeByQueryId() {
      const queryId = queryIdInput.value.trim();

      if (!queryId) {
        showQueryIdError('Please enter a Query ID');
        return;
      }

      if (!validateQueryId(queryId)) {
        showQueryIdError('Invalid format. Expected: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx');
        return;
      }

      hideQueryIdError();

      if (isProcessing) return;

      const opts = [];
      if (includeLineageCheck.checked) opts.push('lineage');
      if (aggressiveOptCheck.checked) opts.push('aggressive');
      const optStr = opts.length > 0 ? ' (' + opts.join(', ') + ')' : '';

      addMessage({ role: 'user', content: 'Optimizing query: ' + queryId.substring(0, 8) + '...' + optStr });
      setProcessing(true);

      vscode.postMessage({
        type: 'optimizeByQueryId',
        payload: {
          queryId: queryId,
          includeLineage: includeLineageCheck.checked,
          aggressive: aggressiveOptCheck.checked
        },
        requestId: Date.now().toString()
      });

      queryIdInput.value = '';
    }

    optimizeByQueryIdBtn.addEventListener('click', optimizeByQueryId);
    queryIdInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        optimizeByQueryId();
      }
    });
    queryIdInput.addEventListener('input', hideQueryIdError);

    function addMessage(msg) {
      const div = document.createElement('div');
      div.className = 'message ' + msg.role;
      div.innerHTML = formatContent(msg.content);

      if (msg.metadata) {
        const meta = document.createElement('div');
        meta.className = 'message-meta';
        meta.textContent = 'via ' + msg.metadata.provider + (msg.metadata.cached ? ' (cached)' : '') +
          ' - ' + msg.metadata.latencyMs + 'ms';
        div.appendChild(meta);
      }

      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function formatContent(content) {
      if (!content) return '';
      // Simple HTML escape and newline handling - avoids regex escaping issues
      return content
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br>');
    }

    function setProcessing(processing) {
      isProcessing = processing;
      sendBtn.disabled = processing;
      loadingEl.style.display = processing ? 'flex' : 'none';
    }

    function setConnected(connected) {
      statusEl.classList.toggle('connected', connected);
    }

    window.addEventListener('message', event => {
      const msg = event.data;

      switch (msg.type) {
        case 'chatResponse':
        case 'analysisComplete':
          if (msg.payload?.message) {
            addMessage(msg.payload.message);
          }
          break;
        case 'status':
          setConnected(msg.payload?.isConnected);
          setProcessing(msg.payload?.isProcessing);
          break;
        case 'error':
          addMessage({ role: 'error', content: msg.error || 'An error occurred' });
          setProcessing(false);
          break;
      }
    });

    inputEl.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });

    // Attach event listeners to buttons (CSP blocks inline onclick handlers)
    document.getElementById('connectBtn').addEventListener('click', connectToSnowflake);
    document.getElementById('analyzeBtn').addEventListener('click', analyzeCurrentFile);
    document.getElementById('optimizeBtn').addEventListener('click', optimizeCurrentFile);
    document.getElementById('clearBtn').addEventListener('click', clearChat);
    document.getElementById('sendBtn').addEventListener('click', sendMessage);

    // Request initial status
    console.log('[EDW Copilot Webview] Script initialized');
    vscode.postMessage({ type: 'getStatus' });
  </script>
</body>
</html>`;
  }

  private getNonce(): string {
    let text = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
      text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
  }
}
