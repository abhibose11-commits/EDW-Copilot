import { SnowflakeClient } from './snowflake-client';
import { ConnectionManager } from './connection-manager';
import { QueryResult, QueryExecutionResult, QueryOptions } from './types';
import { logger } from '../utils/logger';
import { ConnectionError } from '../utils/error-handler';

export interface ExecutionProgress {
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  message: string;
  rowsProcessed?: number;
  elapsedMs?: number;
}

export type ProgressCallback = (progress: ExecutionProgress) => void;

export class QueryExecutor {
  private connectionManager: ConnectionManager;
  private abortController?: AbortController;

  constructor(connectionManager: ConnectionManager) {
    this.connectionManager = connectionManager;
  }

  private getClient(): SnowflakeClient {
    const client = this.connectionManager.getClient();
    if (!client) {
      throw new ConnectionError('Not connected to Snowflake');
    }
    return client;
  }

  async execute<T = Record<string, unknown>>(
    sql: string,
    options?: QueryOptions,
    onProgress?: ProgressCallback
  ): Promise<QueryExecutionResult<T>> {
    if (!this.connectionManager.isConnected()) {
      throw new ConnectionError('Not connected to Snowflake');
    }

    this.abortController = new AbortController();
    const startTime = Date.now();

    try {
      onProgress?.({
        status: 'running',
        message: 'Executing query...',
        elapsedMs: 0,
      });

      const client = this.getClient();
      const result = await client.execute<T>(sql, options?.binds, options);

      onProgress?.({
        status: 'completed',
        message: 'Query completed',
        rowsProcessed: result.rowCount,
        elapsedMs: Date.now() - startTime,
      });

      return {
        ...result,
        sqlText: sql,
      };
    } catch (error) {
      const elapsedMs = Date.now() - startTime;

      onProgress?.({
        status: 'failed',
        message: error instanceof Error ? error.message : 'Query failed',
        elapsedMs,
      });

      throw error;
    }
  }

  async executeMultiple<T = Record<string, unknown>>(
    statements: string[],
    options?: QueryOptions,
    onProgress?: ProgressCallback
  ): Promise<QueryExecutionResult<T>[]> {
    const results: QueryExecutionResult<T>[] = [];

    for (let i = 0; i < statements.length; i++) {
      const sql = statements[i];

      onProgress?.({
        status: 'running',
        message: `Executing statement ${i + 1} of ${statements.length}`,
      });

      try {
        const result = await this.execute<T>(sql, options);
        results.push(result);
      } catch (error) {
        logger.error(`Statement ${i + 1} failed`, error);
        throw error;
      }
    }

    return results;
  }

  async explainQuery(sql: string): Promise<string> {
    const client = this.getClient();
    const explainSql = `EXPLAIN ${sql}`;
    const result = await client.execute<{ EXPLAIN: string }>(explainSql);

    return result.rows.map(row => row.EXPLAIN).join('\n');
  }

  async getQueryProfile(queryId: string): Promise<Record<string, unknown>[]> {
    const client = this.getClient();
    const sql = `
      SELECT *
      FROM TABLE(INFORMATION_SCHEMA.QUERY_HISTORY_BY_SESSION())
      WHERE QUERY_ID = ?
    `;

    const result = await client.execute(sql, [queryId]);
    return result.rows;
  }

  async validateQuery(sql: string): Promise<{ valid: boolean; error?: string }> {
    try {
      // Use EXPLAIN to validate syntax without executing
      await this.explainQuery(sql);
      return { valid: true };
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : 'Invalid SQL',
      };
    }
  }

  cancel(): void {
    this.abortController?.abort();
  }

  async getDatabases(): Promise<string[]> {
    const client = this.getClient();
    const result = await client.execute<{ name: string }>('SHOW DATABASES');
    return result.rows.map(row => row.name);
  }

  async getSchemas(database?: string): Promise<string[]> {
    const client = this.getClient();
    const sql = database ? `SHOW SCHEMAS IN DATABASE ${database}` : 'SHOW SCHEMAS';
    const result = await client.execute<{ name: string }>(sql);
    return result.rows.map(row => row.name);
  }

  async getTables(schema?: string, database?: string): Promise<string[]> {
    const client = this.getClient();
    let sql = 'SHOW TABLES';
    if (schema && database) {
      sql = `SHOW TABLES IN ${database}.${schema}`;
    } else if (schema) {
      sql = `SHOW TABLES IN SCHEMA ${schema}`;
    }

    const result = await client.execute<{ name: string }>(sql);
    return result.rows.map(row => row.name);
  }

  async getColumns(table: string, schema?: string, database?: string): Promise<
    {
      name: string;
      type: string;
      nullable: boolean;
    }[]
  > {
    const client = this.getClient();
    let fullTableName = table;
    if (schema && database) {
      fullTableName = `${database}.${schema}.${table}`;
    } else if (schema) {
      fullTableName = `${schema}.${table}`;
    }

    const result = await client.execute<{
      column_name: string;
      data_type: string;
      is_nullable: string;
    }>(`DESCRIBE TABLE ${fullTableName}`);

    return result.rows.map(row => ({
      name: row.column_name,
      type: row.data_type,
      nullable: row.is_nullable === 'YES',
    }));
  }
}
