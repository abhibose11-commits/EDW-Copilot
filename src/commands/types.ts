import * as vscode from 'vscode';

export interface CommandContext {
  document?: vscode.TextDocument;
  selection?: vscode.Selection;
  uri?: vscode.Uri;
}

export interface CommandResult {
  success: boolean;
  message?: string;
  data?: unknown;
}

export interface CommandHandler {
  id: string;
  title: string;
  handler: (...args: unknown[]) => Promise<void> | void;
}

export interface AnalyzeOptions {
  showPanel?: boolean;
  autoFix?: boolean;
}

export interface OptimizeOptions {
  aggressive?: boolean;
  preserveFormatting?: boolean;
}

export interface FormatOptions {
  useStandards?: boolean;
  useSqlfluff?: boolean;
}

export interface ConnectOptions {
  profile?: string;
  showPicker?: boolean;
}
