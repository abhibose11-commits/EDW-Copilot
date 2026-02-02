import * as vscode from 'vscode';
import { LLMProvider, Recommendation, DataSensitivity } from '../llm/types';
import { ConnectionState } from '../connection/types';
import { Violation } from '../standards/types';

export interface WebviewMessage {
  type: WebviewMessageType;
  payload: unknown;
  requestId?: string;
}

export type WebviewMessageType =
  | 'analyze'
  | 'optimize'
  | 'optimizeByQueryId'
  | 'chat'
  | 'format'
  | 'connect'
  | 'disconnect'
  | 'settings'
  | 'applyFix'
  | 'getStatus'
  | 'clearChat'
  | 'copyCode'
  | 'insertCode';

export interface WebviewResponse {
  type: WebviewResponseType;
  payload: unknown;
  requestId?: string;
  success: boolean;
  error?: string;
}

export type WebviewResponseType =
  | 'result'
  | 'error'
  | 'progress'
  | 'status'
  | 'connectionState'
  | 'analysisComplete'
  | 'chatResponse';

export interface AssistantMessage {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: Date;
  metadata?: MessageMetadata;
}

export type MessageRole = 'user' | 'assistant' | 'system' | 'error';

export interface MessageMetadata {
  provider?: LLMProvider;
  cached?: boolean;
  latencyMs?: number;
  sensitivity?: DataSensitivity;
  tokenUsage?: {
    prompt: number;
    completion: number;
    total: number;
  };
}

export interface RecommendationTreeItem extends vscode.TreeItem {
  recommendation: Recommendation;
  children?: RecommendationTreeItem[];
}

export interface StatusBarState {
  connection: ConnectionState;
  currentProvider?: LLMProvider;
  isProcessing: boolean;
  lastError?: string;
}

export interface DiagnosticInfo {
  violation: Violation;
  uri: vscode.Uri;
  diagnostic: vscode.Diagnostic;
}

export interface QuickFixInfo {
  violation: Violation;
  fix: string;
  range: vscode.Range;
}

export interface CompletionContext {
  triggerCharacter?: string;
  precedingText: string;
  currentWord: string;
  lineNumber: number;
  isInString: boolean;
  isInComment: boolean;
}

export interface SQLSnippet {
  label: string;
  insertText: string;
  documentation: string;
  detail: string;
  sortText?: string;
}

export interface HoverContent {
  keyword: string;
  description: string;
  syntax?: string;
  example?: string;
  documentation?: string;
}

export interface WebviewState {
  messages: AssistantMessage[];
  isConnected: boolean;
  isProcessing: boolean;
  currentFile?: string;
  theme: 'light' | 'dark' | 'high-contrast';
}

export interface AnalysisDisplayResult {
  summary: string;
  recommendations: Recommendation[];
  optimizedCode?: string;
  executionTime: number;
  provider: LLMProvider;
}

export interface ProgressInfo {
  message: string;
  increment?: number;
  total?: number;
  current?: number;
}

export interface IWebviewProvider {
  show(): void;
  hide(): void;
  postMessage(message: WebviewResponse): void;
  onDidReceiveMessage(callback: (message: WebviewMessage) => void): vscode.Disposable;
}

export interface IRecommendationsPanel extends vscode.TreeDataProvider<RecommendationTreeItem> {
  setRecommendations(recommendations: Recommendation[]): void;
  clear(): void;
  getRecommendations(): Recommendation[];
}

export interface IStatusBar {
  update(state: Partial<StatusBarState>): void;
  show(): void;
  hide(): void;
  dispose(): void;
}

export interface IDiagnosticsProvider {
  update(document: vscode.TextDocument, violations: Violation[]): void;
  clear(document?: vscode.TextDocument): void;
  getDiagnostics(uri: vscode.Uri): vscode.Diagnostic[];
}

export interface CodeActionContext {
  document: vscode.TextDocument;
  range: vscode.Range;
  diagnostics: vscode.Diagnostic[];
}

export interface WebviewPanelOptions {
  title: string;
  viewColumn: vscode.ViewColumn;
  enableScripts: boolean;
  retainContextWhenHidden: boolean;
  localResourceRoots: vscode.Uri[];
}
