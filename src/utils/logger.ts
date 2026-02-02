import * as vscode from 'vscode';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

// LogEntry interface for future structured logging
// eslint-disable-next-line @typescript-eslint/no-unused-vars
interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  data?: unknown;
}

export class Logger {
  private static instance: Logger;
  private outputChannel: vscode.OutputChannel;
  private readonly name: string;
  private minLevel: LogLevel = 'info';

  private readonly levelPriority: Record<LogLevel, number> = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
  };

  constructor(name: string = 'EDW Copilot') {
    this.name = name;
    this.outputChannel = vscode.window.createOutputChannel(name);
  }

  static getInstance(name?: string): Logger {
    if (!Logger.instance) {
      Logger.instance = new Logger(name);
    }
    return Logger.instance;
  }

  setMinLevel(level: LogLevel): void {
    this.minLevel = level;
  }

  private shouldLog(level: LogLevel): boolean {
    return this.levelPriority[level] >= this.levelPriority[this.minLevel];
  }

  private formatMessage(level: LogLevel, message: string, data?: unknown): string {
    const timestamp = new Date().toISOString();
    const prefix = `[${timestamp}] [${level.toUpperCase()}]`;

    let formattedMessage = `${prefix} ${message}`;

    if (data !== undefined) {
      try {
        const dataStr = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
        formattedMessage += `\n${dataStr}`;
      } catch {
        formattedMessage += `\n[Unable to serialize data]`;
      }
    }

    return formattedMessage;
  }

  private log(level: LogLevel, message: string, data?: unknown): void {
    if (!this.shouldLog(level)) {
      return;
    }

    const formattedMessage = this.formatMessage(level, message, data);
    this.outputChannel.appendLine(formattedMessage);

    // Also log to console in development
    if (process.env.NODE_ENV !== 'production') {
      const consoleMethod = level === 'error' ? console.error :
                           level === 'warn' ? console.warn :
                           console.log;
      consoleMethod(`[${this.name}]`, formattedMessage);
    }
  }

  debug(message: string, data?: unknown): void {
    this.log('debug', message, data);
  }

  info(message: string, data?: unknown): void {
    this.log('info', message, data);
  }

  warn(message: string, data?: unknown): void {
    this.log('warn', message, data);
  }

  error(message: string, error?: Error | unknown): void {
    let data: unknown;
    if (error instanceof Error) {
      data = {
        name: error.name,
        message: error.message,
        stack: error.stack,
      };
    } else {
      data = error;
    }
    this.log('error', message, data);
  }

  show(): void {
    this.outputChannel.show();
  }

  clear(): void {
    this.outputChannel.clear();
  }

  dispose(): void {
    this.outputChannel.dispose();
  }
}

// Default export for convenience
export const logger = Logger.getInstance();

// Initialize function for extension activation
export function initializeLogger(): void {
  const config = vscode.workspace.getConfiguration('edwCopilot');
  const debugMode = config.get<boolean>('debug', false);
  logger.setMinLevel(debugMode ? 'debug' : 'info');
}
