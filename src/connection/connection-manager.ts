import * as vscode from 'vscode';
import { SnowflakeClient } from './snowflake-client';
import { IConnectionManager, ConnectionState, SnowflakeConnectionConfig } from './types';
import { AzureOAuthProvider } from '../auth/azure-oauth';
import { configManager } from '../utils/config';
import { logger } from '../utils/logger';
import { ConnectionError, errorHandler } from '../utils/error-handler';

type ConnectionStateCallback = (state: ConnectionState) => void;

export class ConnectionManager implements IConnectionManager {
  private client: SnowflakeClient | null = null;
  private authProvider: AzureOAuthProvider;
  private stateCallbacks: ConnectionStateCallback[] = [];
  private reconnectTimer?: NodeJS.Timeout;
  private context: vscode.ExtensionContext;

  constructor(context: vscode.ExtensionContext, authProvider: AzureOAuthProvider) {
    this.context = context;
    this.authProvider = authProvider;
  }

  async connect(): Promise<void> {
    try {
      const snowflakeConfig = configManager.getSnowflakeConfig();

      if (!snowflakeConfig.account) {
        throw new ConnectionError('Snowflake account not configured');
      }

      // Get credentials - try OAuth first, then prompt for username/password
      const connectionConfig = await this.buildConnectionConfig(snowflakeConfig);

      this.client = new SnowflakeClient();
      await this.client.connect(connectionConfig);

      this.notifyStateChange(this.client.getConnectionState());
      this.setupHealthCheck();

      logger.info('Connected to Snowflake successfully');
      void vscode.window.showInformationMessage('Connected to Snowflake');
    } catch (error) {
      this.client = null;
      this.notifyStateChange({ isConnected: false });
      throw error;
    }
  }

  private async buildConnectionConfig(
    snowflakeConfig: ReturnType<typeof configManager.getSnowflakeConfig>
  ): Promise<SnowflakeConnectionConfig> {
    const baseConfig: SnowflakeConnectionConfig = {
      account: snowflakeConfig.account,
      warehouse: snowflakeConfig.warehouse,
      database: snowflakeConfig.database,
      schema: snowflakeConfig.schema,
      role: snowflakeConfig.role,
      clientSessionKeepAlive: true,
    };

    // Try OAuth authentication first
    const oauthConfig = configManager.getOAuthConfig();
    if (oauthConfig.clientId && oauthConfig.tokenEndpoint) {
      try {
        await this.authProvider.initialize();
        const authResult = await this.authProvider.authenticate();
        if (authResult.success && authResult.token) {
          return {
            ...baseConfig,
            authenticator: 'OAUTH',
            token: authResult.token.accessToken,
          };
        }
      } catch (error) {
        logger.warn('OAuth authentication failed, falling back to credentials', error);
      }
    }

    // Fall back to username/password
    const credentials = await this.promptForCredentials();
    if (!credentials) {
      throw new ConnectionError('Authentication cancelled');
    }

    return {
      ...baseConfig,
      username: credentials.username,
      password: credentials.password,
    };
  }

  private async promptForCredentials(): Promise<{ username: string; password: string } | null> {
    const username = await vscode.window.showInputBox({
      prompt: 'Enter Snowflake username',
      placeHolder: 'username',
      ignoreFocusOut: true,
    });

    if (!username) {
      return null;
    }

    const password = await vscode.window.showInputBox({
      prompt: 'Enter Snowflake password',
      password: true,
      ignoreFocusOut: true,
    });

    if (!password) {
      return null;
    }

    return { username, password };
  }

  async disconnect(): Promise<void> {
    this.clearHealthCheck();

    if (this.client) {
      try {
        await this.client.disconnect();
      } catch (error) {
        errorHandler.handleSilent(error, 'Disconnect');
      }
      this.client = null;
    }

    this.notifyStateChange({ isConnected: false });
    logger.info('Disconnected from Snowflake');
  }

  getClient(): SnowflakeClient | undefined {
    return this.client || undefined;
  }

  isConnected(): boolean {
    return this.client?.isConnected() ?? false;
  }

  getConnectionState(): ConnectionState {
    return this.client?.getConnectionState() ?? { isConnected: false };
  }

  getStatus(): ConnectionState {
    return this.getConnectionState();
  }

  onConnectionStateChange(callback: ConnectionStateCallback): void {
    this.stateCallbacks.push(callback);
  }

  onConnectionChange(callback: (isConnected: boolean) => void): void {
    this.onConnectionStateChange(state => callback(state.isConnected));
  }

  async autoConnect(): Promise<void> {
    return this.connect();
  }

  async getDatabases(): Promise<string[]> {
    if (!this.client) {
      throw new ConnectionError('Not connected');
    }
    const result = await this.client.executeQuery<{ name: string }>('SHOW DATABASES');
    return result.map(row => row.name);
  }

  async getSchemas(database?: string): Promise<string[]> {
    if (!this.client) {
      throw new ConnectionError('Not connected');
    }
    const db = database || this.getConnectionState().database;
    const result = await this.client.executeQuery<{ name: string }>(`SHOW SCHEMAS IN DATABASE "${db}"`);
    return result.map(row => row.name);
  }

  async getWarehouses(): Promise<string[]> {
    if (!this.client) {
      throw new ConnectionError('Not connected');
    }
    const result = await this.client.executeQuery<{ name: string }>('SHOW WAREHOUSES');
    return result.map(row => row.name);
  }

  async getTables(schema?: string): Promise<string[]> {
    if (!this.client) {
      throw new ConnectionError('Not connected');
    }
    const state = this.getConnectionState();
    const sch = schema || state.schema || 'PUBLIC';
    const db = state.database || '';
    const result = await this.client.executeQuery<{ name: string }>(`SHOW TABLES IN "${db}"."${sch}"`);
    return result.map(row => row.name);
  }

  async useDatabase(database: string): Promise<void> {
    if (!this.client) {
      throw new ConnectionError('Not connected');
    }
    await this.client.executeQuery(`USE DATABASE "${database}"`);
    logger.info(`Switched to database: ${database}`);
  }

  async useSchema(schema: string): Promise<void> {
    if (!this.client) {
      throw new ConnectionError('Not connected');
    }
    await this.client.executeQuery(`USE SCHEMA "${schema}"`);
    logger.info(`Switched to schema: ${schema}`);
  }

  async useWarehouse(warehouse: string): Promise<void> {
    if (!this.client) {
      throw new ConnectionError('Not connected');
    }
    await this.client.executeQuery(`USE WAREHOUSE "${warehouse}"`);
    logger.info(`Switched to warehouse: ${warehouse}`);
  }

  private notifyStateChange(state: ConnectionState): void {
    for (const callback of this.stateCallbacks) {
      try {
        callback(state);
      } catch (error) {
        errorHandler.handleSilent(error, 'State callback');
      }
    }
  }

  private setupHealthCheck(): void {
    this.clearHealthCheck();

    // Check connection health every 5 minutes
    this.reconnectTimer = setInterval(async () => {
      if (this.client && this.client.isConnected()) {
        const isHealthy = await this.client.testConnection();
        if (!isHealthy) {
          logger.warn('Connection health check failed, attempting reconnect');
          await this.reconnect();
        }
      }
    }, 5 * 60 * 1000);
  }

  private clearHealthCheck(): void {
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  private async reconnect(): Promise<void> {
    try {
      await this.disconnect();
      await this.connect();
    } catch (error) {
      logger.error('Reconnection failed', error);
      void vscode.window.showErrorMessage(
        'Lost connection to Snowflake. Please reconnect manually.'
      );
    }
  }

  async testConnection(): Promise<boolean> {
    if (!this.client) {
      return false;
    }
    return this.client.testConnection();
  }

  dispose(): void {
    this.clearHealthCheck();
    if (this.client) {
      void this.client.disconnect();
    }
  }
}
