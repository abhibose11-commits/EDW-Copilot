import * as vscode from 'vscode';
import { logger } from './logger';

export class EDWCopilotError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly userMessage?: string,
    public readonly originalError?: Error
  ) {
    super(message);
    this.name = 'EDWCopilotError';
  }
}

export class ConnectionError extends EDWCopilotError {
  constructor(message: string, originalError?: Error) {
    super(
      message,
      'CONNECTION_ERROR',
      'Failed to connect to Snowflake. Please check your credentials and network connection.',
      originalError
    );
    this.name = 'ConnectionError';
  }
}

export class AuthenticationError extends EDWCopilotError {
  constructor(message: string, originalError?: Error) {
    super(
      message,
      'AUTH_ERROR',
      'Authentication failed. Please check your credentials.',
      originalError
    );
    this.name = 'AuthenticationError';
  }
}

export class LLMError extends EDWCopilotError {
  constructor(message: string, provider: string, originalError?: Error) {
    super(
      message,
      'LLM_ERROR',
      `AI service (${provider}) is temporarily unavailable. Please try again.`,
      originalError
    );
    this.name = 'LLMError';
  }
}

export class ValidationError extends EDWCopilotError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR', message);
    this.name = 'ValidationError';
  }
}

export class ConfigurationError extends EDWCopilotError {
  constructor(message: string) {
    super(
      message,
      'CONFIG_ERROR',
      `Configuration error: ${message}. Please check your settings.`
    );
    this.name = 'ConfigurationError';
  }
}

export interface ErrorAction {
  title: string;
  action: () => void | Promise<void>;
}

export class ErrorHandler {
  private static instance: ErrorHandler;

  static getInstance(): ErrorHandler {
    if (!ErrorHandler.instance) {
      ErrorHandler.instance = new ErrorHandler();
    }
    return ErrorHandler.instance;
  }

  handle(error: unknown, context?: string): void {
    const errorMessage = this.formatError(error);
    const logMessage = context ? `[${context}] ${errorMessage}` : errorMessage;

    logger.error(logMessage, error);

    if (error instanceof EDWCopilotError) {
      this.showUserError(error.userMessage || error.message);
    } else if (error instanceof Error) {
      this.showUserError(`An error occurred: ${error.message}`);
    } else {
      this.showUserError('An unexpected error occurred. Check the output panel for details.');
    }
  }

  async handleWithActions(
    error: unknown,
    context: string,
    actions: ErrorAction[]
  ): Promise<void> {
    const errorMessage = this.formatError(error);
    logger.error(`[${context}] ${errorMessage}`, error);

    let userMessage: string;
    if (error instanceof EDWCopilotError) {
      userMessage = error.userMessage || error.message;
    } else if (error instanceof Error) {
      userMessage = error.message;
    } else {
      userMessage = 'An unexpected error occurred';
    }

    const actionTitles = actions.map(a => a.title);
    const selected = await vscode.window.showErrorMessage(
      userMessage,
      ...actionTitles
    );

    if (selected) {
      const action = actions.find(a => a.title === selected);
      if (action) {
        try {
          await action.action();
        } catch (actionError) {
          logger.error('Error action failed', actionError);
        }
      }
    }
  }

  handleSilent(error: unknown, context?: string): void {
    const errorMessage = this.formatError(error);
    const logMessage = context ? `[${context}] ${errorMessage}` : errorMessage;
    logger.error(logMessage, error);
  }

  private formatError(error: unknown): string {
    if (error instanceof Error) {
      return `${error.name}: ${error.message}`;
    }
    if (typeof error === 'string') {
      return error;
    }
    return String(error);
  }

  private showUserError(message: string): void {
    void vscode.window.showErrorMessage(`EDW Copilot: ${message}`);
  }

  wrap<T extends (...args: unknown[]) => unknown>(
    fn: T,
    context: string
  ): (...args: Parameters<T>) => ReturnType<T> | undefined {
    return (...args: Parameters<T>): ReturnType<T> | undefined => {
      try {
        const result = fn(...args);
        if (result instanceof Promise) {
          return result.catch((error: unknown) => {
            this.handle(error, context);
            return undefined;
          }) as ReturnType<T>;
        }
        return result as ReturnType<T>;
      } catch (error) {
        this.handle(error, context);
        return undefined;
      }
    };
  }

  async wrapAsync<T>(
    fn: () => Promise<T>,
    context: string,
    fallback?: T
  ): Promise<T | undefined> {
    try {
      return await fn();
    } catch (error) {
      this.handle(error, context);
      return fallback;
    }
  }
}

export const errorHandler = ErrorHandler.getInstance();
