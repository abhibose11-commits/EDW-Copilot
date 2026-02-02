import * as vscode from 'vscode';
import type { ConnectionState } from '../connection/types';
import { ConnectionManager } from '../connection/connection-manager';
import { LLMProvider } from '../llm/types';
import { IStatusBar, StatusBarState } from './types';

// Re-export for type usage
export type { ConnectionState };

export class StatusBarManager implements vscode.Disposable {
  private statusBar: StatusBar;
  private connectionManager: ConnectionManager;

  constructor(connectionManager: ConnectionManager) {
    this.connectionManager = connectionManager;
    this.statusBar = new StatusBar();
    this.update();
  }

  update(): void {
    const isConnected = this.connectionManager.isConnected();
    const status = this.connectionManager.getStatus();

    this.statusBar.update({
      connection: {
        isConnected,
        account: status.account,
        warehouse: status.warehouse,
        database: status.database,
        schema: status.schema,
        role: status.role,
        lastConnected: isConnected ? new Date() : undefined,
      },
    });
  }

  setProcessing(isProcessing: boolean): void {
    this.statusBar.update({ isProcessing });
  }

  setProvider(provider: LLMProvider): void {
    this.statusBar.update({ currentProvider: provider });
  }

  show(): void {
    this.statusBar.show();
  }

  hide(): void {
    this.statusBar.hide();
  }

  dispose(): void {
    this.statusBar.dispose();
  }
}

export class StatusBar implements IStatusBar {
  private connectionItem: vscode.StatusBarItem;
  private providerItem: vscode.StatusBarItem;
  private state: StatusBarState = {
    connection: { isConnected: false },
    isProcessing: false,
  };

  constructor() {
    // Connection status item
    this.connectionItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100
    );
    this.connectionItem.command = 'edwCopilot.connectSnowflake';
    this.connectionItem.tooltip = 'Click to connect to Snowflake';

    // LLM provider item
    this.providerItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      99
    );
    this.providerItem.command = 'edwCopilot.showQuotas';
    this.providerItem.tooltip = 'Click to view LLM quota status';

    this.updateDisplay();
    this.show();
  }

  update(state: Partial<StatusBarState>): void {
    if (state.connection !== undefined) {
      this.state.connection = state.connection;
    }
    if (state.currentProvider !== undefined) {
      this.state.currentProvider = state.currentProvider;
    }
    if (state.isProcessing !== undefined) {
      this.state.isProcessing = state.isProcessing;
    }
    if (state.lastError !== undefined) {
      this.state.lastError = state.lastError;
    }

    this.updateDisplay();
  }

  private updateDisplay(): void {
    // Connection status
    if (this.state.isProcessing) {
      this.connectionItem.text = '$(sync~spin) EDW Copilot';
      this.connectionItem.tooltip = 'Processing...';
    } else if (this.state.connection.isConnected) {
      const db = this.state.connection.database || '';
      const schema = this.state.connection.schema || '';
      this.connectionItem.text = `$(database) ${db}.${schema}`;
      this.connectionItem.tooltip = this.buildConnectionTooltip();
      this.connectionItem.backgroundColor = undefined;
    } else {
      this.connectionItem.text = '$(database) Disconnected';
      this.connectionItem.tooltip = 'Click to connect to Snowflake';
      this.connectionItem.backgroundColor = new vscode.ThemeColor(
        'statusBarItem.warningBackground'
      );
    }

    // Provider status
    if (this.state.currentProvider) {
      this.providerItem.text = `$(hubot) ${this.formatProviderName(this.state.currentProvider)}`;
      this.providerItem.show();
    } else {
      this.providerItem.hide();
    }
  }

  private buildConnectionTooltip(): string {
    const conn = this.state.connection;
    const parts = [
      'Connected to Snowflake',
      '',
      `Account: ${conn.account || 'N/A'}`,
      `Warehouse: ${conn.warehouse || 'N/A'}`,
      `Database: ${conn.database || 'N/A'}`,
      `Schema: ${conn.schema || 'N/A'}`,
      `Role: ${conn.role || 'N/A'}`,
    ];

    if (conn.lastConnected) {
      parts.push('');
      parts.push(`Connected since: ${conn.lastConnected.toLocaleTimeString()}`);
    }

    return parts.join('\n');
  }

  private formatProviderName(provider: LLMProvider): string {
    switch (provider) {
      case 'cortex':
        return 'Cortex';
      case 'ollama':
        return 'Local';
      case 'claude':
        return 'Claude';
      case 'azure-openai':
        return 'Azure';
      default:
        return provider;
    }
  }

  show(): void {
    this.connectionItem.show();
  }

  hide(): void {
    this.connectionItem.hide();
    this.providerItem.hide();
  }

  dispose(): void {
    this.connectionItem.dispose();
    this.providerItem.dispose();
  }
}
