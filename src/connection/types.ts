export interface SnowflakeConnectionConfig {
  account: string;
  username?: string;
  password?: string;
  warehouse: string;
  database: string;
  schema: string;
  role: string;
  authenticator?: 'SNOWFLAKE' | 'OAUTH' | 'EXTERNALBROWSER' | 'SNOWFLAKE_JWT';
  token?: string;
  privateKey?: string;
  privateKeyPath?: string;
  privateKeyPass?: string;
  clientSessionKeepAlive?: boolean;
  clientSessionKeepAliveHeartbeatFrequency?: number;
}

export interface ConnectionState {
  isConnected: boolean;
  account?: string;
  warehouse?: string;
  database?: string;
  schema?: string;
  role?: string;
  lastConnected?: Date;
  connectionId?: string;
}

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
  columns: ColumnMetadata[];
  executionTime: number;
  queryId: string;
}

export interface ColumnMetadata {
  name: string;
  type: string;
  nullable: boolean;
  precision?: number;
  scale?: number;
  byteLength?: number;
}

export interface DatabaseMetadata {
  name: string;
  schemas: SchemaMetadata[];
}

export interface SchemaMetadata {
  name: string;
  tables: TableMetadata[];
  views: ViewMetadata[];
}

export interface TableMetadata {
  name: string;
  type: 'TABLE' | 'VIEW' | 'EXTERNAL_TABLE';
  columns: ColumnMetadata[];
  rowCount?: number;
  createdAt?: Date;
}

export interface ViewMetadata {
  name: string;
  columns: ColumnMetadata[];
  definition?: string;
}

export interface ISnowflakeClient {
  connect(config: SnowflakeConnectionConfig): Promise<void>;
  disconnect(): Promise<void>;
  execute<T = Record<string, unknown>>(sql: string, binds?: unknown[]): Promise<QueryResult<T>>;
  isConnected(): boolean;
  getConnectionState(): ConnectionState;
  testConnection(): Promise<boolean>;
}

export interface IConnectionManager {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getClient(): ISnowflakeClient | undefined;
  isConnected(): boolean;
  getConnectionState(): ConnectionState;
  onConnectionStateChange(callback: (state: ConnectionState) => void): void;
}

export interface QueryOptions {
  timeout?: number;
  binds?: unknown[];
  streamResult?: boolean;
  fetchAsString?: string[];
}

export interface QueryExecutionResult<T = Record<string, unknown>> extends QueryResult<T> {
  sqlText: string;
  statementStatusUrl?: string;
}

export interface ConnectionPoolConfig {
  minConnections: number;
  maxConnections: number;
  idleTimeoutMs: number;
  acquireTimeoutMs: number;
}

export interface PooledConnection {
  id: string;
  connection: ISnowflakeClient;
  lastUsed: Date;
  inUse: boolean;
}
