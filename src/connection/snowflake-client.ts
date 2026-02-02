import * as snowflake from 'snowflake-sdk';
import {
  ISnowflakeClient,
  SnowflakeConnectionConfig,
  ConnectionState,
  QueryResult,
  ColumnMetadata,
  QueryOptions,
} from './types';
import { logger } from '../utils/logger';
import { ConnectionError } from '../utils/error-handler';

export class SnowflakeClient implements ISnowflakeClient {
  private connection: snowflake.Connection | null = null;
  private connectionState: ConnectionState = { isConnected: false };
  private config: SnowflakeConnectionConfig | null = null;

  async connect(config: SnowflakeConnectionConfig): Promise<void> {
    if (this.connection && this.connectionState.isConnected) {
      logger.warn('Already connected to Snowflake');
      return;
    }

    this.config = config;

    try {
      logger.info(`Connecting to Snowflake account: ${config.account}`);

      const connectionOptions: snowflake.ConnectionOptions = {
        account: config.account,
        warehouse: config.warehouse,
        database: config.database,
        schema: config.schema,
        role: config.role,
        clientSessionKeepAlive: config.clientSessionKeepAlive ?? true,
        clientSessionKeepAliveHeartbeatFrequency:
          config.clientSessionKeepAliveHeartbeatFrequency ?? 3600,
      };

      // Set authentication method
      if (config.authenticator === 'OAUTH' && config.token) {
        connectionOptions.authenticator = 'OAUTH';
        connectionOptions.token = config.token;
      } else if (config.username && config.password) {
        connectionOptions.username = config.username;
        connectionOptions.password = config.password;
      } else if (config.privateKey || config.privateKeyPath) {
        connectionOptions.authenticator = 'SNOWFLAKE_JWT';
        connectionOptions.username = config.username;
        if (config.privateKey) {
          connectionOptions.privateKey = config.privateKey;
        } else if (config.privateKeyPath) {
          connectionOptions.privateKeyPath = config.privateKeyPath;
        }
        if (config.privateKeyPass) {
          connectionOptions.privateKeyPass = config.privateKeyPass;
        }
      } else {
        throw new ConnectionError('No valid authentication method provided');
      }

      this.connection = snowflake.createConnection(connectionOptions);

      await new Promise<void>((resolve, reject) => {
        this.connection!.connect((err, conn) => {
          if (err) {
            reject(new ConnectionError(`Failed to connect: ${err.message}`, err));
          } else {
            logger.info('Successfully connected to Snowflake');
            this.connectionState = {
              isConnected: true,
              account: config.account,
              warehouse: config.warehouse,
              database: config.database,
              schema: config.schema,
              role: config.role,
              lastConnected: new Date(),
              connectionId: conn.getId(),
            };
            resolve();
          }
        });
      });
    } catch (error) {
      this.connectionState = { isConnected: false };
      throw error instanceof ConnectionError
        ? error
        : new ConnectionError('Connection failed', error as Error);
    }
  }

  async disconnect(): Promise<void> {
    if (!this.connection) {
      return;
    }

    try {
      await new Promise<void>((resolve, reject) => {
        this.connection!.destroy((err) => {
          if (err) {
            reject(new ConnectionError(`Failed to disconnect: ${err.message}`, err));
          } else {
            logger.info('Disconnected from Snowflake');
            resolve();
          }
        });
      });
    } finally {
      this.connection = null;
      this.connectionState = { isConnected: false };
    }
  }

  async execute<T = Record<string, unknown>>(
    sql: string,
    binds?: unknown[],
    options?: QueryOptions
  ): Promise<QueryResult<T>> {
    if (!this.connection || !this.connectionState.isConnected) {
      throw new ConnectionError('Not connected to Snowflake');
    }

    const startTime = Date.now();

    return new Promise((resolve, reject) => {
      this.connection!.execute({
        sqlText: sql,
        binds: binds as snowflake.Binds,
        complete: (err, stmt, rows) => {
          if (err) {
            logger.error('Query execution failed', err);
            reject(new ConnectionError(`Query failed: ${err.message}`, err));
            return;
          }

          const executionTime = Date.now() - startTime;
          const columns = this.extractColumnMetadata(stmt);

          const result: QueryResult<T> = {
            rows: (rows || []) as T[],
            rowCount: rows?.length || 0,
            columns,
            executionTime,
            queryId: stmt.getStatementId(),
          };

          logger.debug(`Query executed in ${executionTime}ms, ${result.rowCount} rows`);
          resolve(result);
        },
        streamResult: options?.streamResult,
        fetchAsString: options?.fetchAsString as snowflake.SnowflakeDataType[],
      });
    });
  }

  private extractColumnMetadata(stmt: snowflake.Statement): ColumnMetadata[] {
    const columns: ColumnMetadata[] = [];

    try {
      const stmtColumns = stmt.getColumns();
      for (const col of stmtColumns) {
        columns.push({
          name: col.getName(),
          type: col.getType(),
          nullable: col.isNullable(),
          precision: col.getPrecision(),
          scale: col.getScale(),
        });
      }
    } catch {
      // Column metadata may not be available for all statement types
    }

    return columns;
  }

  isConnected(): boolean {
    return this.connectionState.isConnected && this.connection !== null;
  }

  getConnectionState(): ConnectionState {
    return { ...this.connectionState };
  }

  async testConnection(): Promise<boolean> {
    if (!this.isConnected()) {
      return false;
    }

    try {
      await this.execute('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async setDatabase(database: string): Promise<void> {
    await this.execute(`USE DATABASE ${database}`);
    this.connectionState.database = database;
  }

  async setSchema(schema: string): Promise<void> {
    await this.execute(`USE SCHEMA ${schema}`);
    this.connectionState.schema = schema;
  }

  async setWarehouse(warehouse: string): Promise<void> {
    await this.execute(`USE WAREHOUSE ${warehouse}`);
    this.connectionState.warehouse = warehouse;
  }

  async setRole(role: string): Promise<void> {
    await this.execute(`USE ROLE ${role}`);
    this.connectionState.role = role;
  }

  getConfig(): SnowflakeConnectionConfig | null {
    return this.config;
  }
}
