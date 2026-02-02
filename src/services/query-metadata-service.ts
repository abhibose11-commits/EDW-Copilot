import { ConnectionManager } from '../connection/connection-manager';
import {
  QueryHistoryRecord,
  AccessHistoryRecord,
  QueryOptimizationContext,
  ObjectAccess,
  ObjectModification,
} from '../llm/types';
import { logger } from '../utils/logger';
import { ConnectionError } from '../utils/error-handler';

export class QueryMetadataService {
  private connectionManager: ConnectionManager;
  private cache: Map<string, { data: QueryOptimizationContext; timestamp: number }> = new Map();
  private readonly CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

  constructor(connectionManager: ConnectionManager) {
    this.connectionManager = connectionManager;
  }

  /**
   * Build complete optimization context for a Query ID.
   * Uses dual-source approach: tries session history first (instant),
   * then falls back to ACCOUNT_USAGE (45-min latency).
   */
  async buildOptimizationContext(queryId: string): Promise<QueryOptimizationContext> {
    // Check cache first
    const cached = this.cache.get(queryId);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL_MS) {
      logger.debug(`Using cached optimization context for ${queryId}`);
      return cached.data;
    }

    if (!this.connectionManager.isConnected()) {
      throw new ConnectionError('Not connected to Snowflake');
    }

    // Try dual-source approach
    let queryHistory = await this.getQueryHistoryFromSession(queryId);
    let source: 'session' | 'account_usage' = 'session';

    if (!queryHistory) {
      logger.debug(`Query ${queryId} not found in session, trying ACCOUNT_USAGE...`);
      queryHistory = await this.getQueryHistoryFromAccountUsage(queryId);
      source = 'account_usage';
    }

    if (!queryHistory) {
      throw new Error(
        `Query ID ${queryId} not found. ` +
          'If the query was executed recently (within 45 minutes), ' +
          'it may not yet be available in ACCOUNT_USAGE. Please try again later.'
      );
    }

    // Try to get access history (Enterprise Edition only)
    let accessHistory: AccessHistoryRecord | undefined;
    try {
      const ah = await this.getAccessHistory(queryId);
      accessHistory = ah ?? undefined;
    } catch (error) {
      logger.debug('ACCESS_HISTORY not available (may require Enterprise Edition)');
    }

    const context: QueryOptimizationContext = {
      queryHistory,
      accessHistory,
      source,
    };

    // Cache the result
    this.cache.set(queryId, { data: context, timestamp: Date.now() });

    return context;
  }

  /**
   * Get query history from INFORMATION_SCHEMA.QUERY_HISTORY_BY_SESSION()
   * This is instant but only covers the current session.
   */
  private async getQueryHistoryFromSession(queryId: string): Promise<QueryHistoryRecord | null> {
    const client = this.connectionManager.getClient();
    if (!client) {
      return null;
    }

    try {
      const sql = `
        SELECT *
        FROM TABLE(INFORMATION_SCHEMA.QUERY_HISTORY_BY_SESSION())
        WHERE QUERY_ID = ?
        LIMIT 1
      `;

      const result = await client.execute<Record<string, unknown>>(sql, [queryId]);

      if (result.rows.length === 0) {
        return null;
      }

      return this.parseQueryHistoryRow(result.rows[0]);
    } catch (error) {
      logger.debug('Failed to query QUERY_HISTORY_BY_SESSION', error);
      return null;
    }
  }

  /**
   * Get query history from SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY
   * Has 45-minute latency but covers all historical queries (365 days).
   */
  private async getQueryHistoryFromAccountUsage(queryId: string): Promise<QueryHistoryRecord | null> {
    const client = this.connectionManager.getClient();
    if (!client) {
      return null;
    }

    try {
      const sql = `
        SELECT
          QUERY_ID,
          QUERY_TEXT,
          QUERY_TYPE,
          SESSION_ID,
          USER_NAME,
          ROLE_NAME,
          WAREHOUSE_NAME,
          WAREHOUSE_SIZE,
          WAREHOUSE_TYPE,
          START_TIME,
          END_TIME,
          TOTAL_ELAPSED_TIME,
          EXECUTION_TIME,
          COMPILATION_TIME,
          QUEUED_PROVISIONING_TIME,
          QUEUED_REPAIR_TIME,
          QUEUED_OVERLOAD_TIME,
          TRANSACTION_BLOCKED_TIME,
          BYTES_SCANNED,
          BYTES_WRITTEN,
          ROWS_PRODUCED,
          ROWS_INSERTED,
          ROWS_UPDATED,
          ROWS_DELETED,
          PERCENTAGE_SCANNED_FROM_CACHE,
          BYTES_SPILLED_TO_LOCAL_STORAGE,
          BYTES_SPILLED_TO_REMOTE_STORAGE,
          PARTITIONS_SCANNED,
          PARTITIONS_TOTAL,
          EXECUTION_STATUS,
          ERROR_CODE,
          ERROR_MESSAGE,
          QUERY_RETRY_TIME,
          QUERY_RETRY_CAUSE,
          CREDITS_USED_CLOUD_SERVICES
        FROM SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY
        WHERE QUERY_ID = ?
        LIMIT 1
      `;

      const result = await client.execute<Record<string, unknown>>(sql, [queryId]);

      if (result.rows.length === 0) {
        return null;
      }

      return this.parseQueryHistoryRow(result.rows[0]);
    } catch (error) {
      logger.debug('Failed to query ACCOUNT_USAGE.QUERY_HISTORY', error);
      return null;
    }
  }

  /**
   * Get access history from SNOWFLAKE.ACCOUNT_USAGE.ACCESS_HISTORY
   * Requires Enterprise Edition.
   */
  private async getAccessHistory(queryId: string): Promise<AccessHistoryRecord | null> {
    const client = this.connectionManager.getClient();
    if (!client) {
      return null;
    }

    try {
      const sql = `
        SELECT
          QUERY_ID,
          QUERY_START_TIME,
          USER_NAME,
          DIRECT_OBJECTS_ACCESSED,
          BASE_OBJECTS_ACCESSED,
          OBJECTS_MODIFIED,
          POLICY_NAME
        FROM SNOWFLAKE.ACCOUNT_USAGE.ACCESS_HISTORY
        WHERE QUERY_ID = ?
        LIMIT 1
      `;

      const result = await client.execute<Record<string, unknown>>(sql, [queryId]);

      if (result.rows.length === 0) {
        return null;
      }

      return this.parseAccessHistoryRow(result.rows[0]);
    } catch (error) {
      // ACCESS_HISTORY requires Enterprise Edition
      logger.debug('ACCESS_HISTORY query failed', error);
      return null;
    }
  }

  /**
   * Parse a raw query history row into a typed record.
   * Handles both INFORMATION_SCHEMA and ACCOUNT_USAGE column formats.
   */
  private parseQueryHistoryRow(row: Record<string, unknown>): QueryHistoryRecord {
    // Column names may be uppercase or lowercase depending on source
    const get = (key: string): unknown => row[key] ?? row[key.toUpperCase()] ?? row[key.toLowerCase()];

    return {
      queryId: String(get('QUERY_ID') || get('query_id') || ''),
      queryText: String(get('QUERY_TEXT') || get('query_text') || ''),
      queryType: String(get('QUERY_TYPE') || get('query_type') || 'UNKNOWN'),
      sessionId: Number(get('SESSION_ID') || get('session_id')) || undefined,
      userName: String(get('USER_NAME') || get('user_name') || ''),
      roleName: String(get('ROLE_NAME') || get('role_name') || ''),
      warehouseName: String(get('WAREHOUSE_NAME') || get('warehouse_name') || ''),
      warehouseSize: String(get('WAREHOUSE_SIZE') || get('warehouse_size') || 'UNKNOWN'),
      warehouseType: String(get('WAREHOUSE_TYPE') || get('warehouse_type') || ''),

      // Timing
      startTime: new Date(get('START_TIME') as string || get('start_time') as string || Date.now()),
      endTime: get('END_TIME') || get('end_time')
        ? new Date(get('END_TIME') as string || get('end_time') as string)
        : undefined,
      totalElapsedTime: Number(get('TOTAL_ELAPSED_TIME') || get('total_elapsed_time')) || 0,
      executionTime: Number(get('EXECUTION_TIME') || get('execution_time')) || 0,
      compilationTime: Number(get('COMPILATION_TIME') || get('compilation_time')) || 0,
      queuedProvisioningTime: Number(get('QUEUED_PROVISIONING_TIME') || get('queued_provisioning_time')) || 0,
      queuedRepairTime: Number(get('QUEUED_REPAIR_TIME') || get('queued_repair_time')) || 0,
      queuedOverloadTime: Number(get('QUEUED_OVERLOAD_TIME') || get('queued_overload_time')) || 0,
      transactionBlockedTime: Number(get('TRANSACTION_BLOCKED_TIME') || get('transaction_blocked_time')) || 0,

      // Data metrics
      bytesScanned: Number(get('BYTES_SCANNED') || get('bytes_scanned')) || 0,
      bytesWritten: Number(get('BYTES_WRITTEN') || get('bytes_written')) || 0,
      rowsProduced: Number(get('ROWS_PRODUCED') || get('rows_produced')) || 0,
      rowsInserted: Number(get('ROWS_INSERTED') || get('rows_inserted')) || 0,
      rowsUpdated: Number(get('ROWS_UPDATED') || get('rows_updated')) || 0,
      rowsDeleted: Number(get('ROWS_DELETED') || get('rows_deleted')) || 0,

      // Performance
      percentageScanFromCache: Number(get('PERCENTAGE_SCANNED_FROM_CACHE') || get('percentage_scanned_from_cache')) || 0,
      bytesSpilledToLocalStorage: Number(get('BYTES_SPILLED_TO_LOCAL_STORAGE') || get('bytes_spilled_to_local_storage')) || 0,
      bytesSpilledToRemoteStorage: Number(get('BYTES_SPILLED_TO_REMOTE_STORAGE') || get('bytes_spilled_to_remote_storage')) || 0,
      partitionsScanned: Number(get('PARTITIONS_SCANNED') || get('partitions_scanned')) || 0,
      partitionsTotal: Number(get('PARTITIONS_TOTAL') || get('partitions_total')) || 0,

      // Status
      executionStatus: (get('EXECUTION_STATUS') || get('execution_status') || 'SUCCESS') as QueryHistoryRecord['executionStatus'],
      errorCode: get('ERROR_CODE') as string || get('error_code') as string || undefined,
      errorMessage: get('ERROR_MESSAGE') as string || get('error_message') as string || undefined,
      queryRetryTime: Number(get('QUERY_RETRY_TIME') || get('query_retry_time')) || 0,
      queryRetryCause: get('QUERY_RETRY_CAUSE') as string || get('query_retry_cause') as string || undefined,

      // Credits
      creditsUsedCloudServices: Number(get('CREDITS_USED_CLOUD_SERVICES') || get('credits_used_cloud_services')) || 0,
    };
  }

  /**
   * Parse a raw access history row into a typed record.
   * ACCESS_HISTORY columns contain VARIANT (JSON) data.
   */
  private parseAccessHistoryRow(row: Record<string, unknown>): AccessHistoryRecord {
    const get = (key: string): unknown => row[key] ?? row[key.toUpperCase()] ?? row[key.toLowerCase()];

    // Parse JSON arrays for object access
    const parseObjectAccess = (data: unknown): ObjectAccess[] => {
      if (!data) return [];
      try {
        const parsed = typeof data === 'string' ? JSON.parse(data) : data;
        if (!Array.isArray(parsed)) return [];
        return parsed.map((obj: Record<string, unknown>) => {
          const cols = obj.columns || obj.COLUMNS;
          return {
            objectDomain: (obj.objectDomain || obj.OBJECT_DOMAIN || 'TABLE') as ObjectAccess['objectDomain'],
            objectName: String(obj.objectName || obj.OBJECT_NAME || ''),
            objectId: Number(obj.objectId || obj.OBJECT_ID) || undefined,
            columnNames: Array.isArray(cols)
              ? (cols as Array<{ columnName?: string; COLUMN_NAME?: string }>).map((c) =>
                  String(c.columnName || c.COLUMN_NAME || '')
                )
              : undefined,
          };
        });
      } catch {
        return [];
      }
    };

    const parseObjectModification = (data: unknown): ObjectModification[] => {
      if (!data) return [];
      try {
        const parsed = typeof data === 'string' ? JSON.parse(data) : data;
        if (!Array.isArray(parsed)) return [];
        return parsed.map((obj: Record<string, unknown>) => {
          const cols = obj.columns || obj.COLUMNS;
          return {
            objectDomain: String(obj.objectDomain || obj.OBJECT_DOMAIN || ''),
            objectName: String(obj.objectName || obj.OBJECT_NAME || ''),
            columnNames: Array.isArray(cols)
              ? (cols as Array<{ columnName?: string; COLUMN_NAME?: string }>).map((c) =>
                  String(c.columnName || c.COLUMN_NAME || '')
                )
              : undefined,
          };
        });
      } catch {
        return [];
      }
    };

    return {
      queryId: String(get('QUERY_ID') || get('query_id') || ''),
      queryStartTime: new Date(get('QUERY_START_TIME') as string || get('query_start_time') as string || Date.now()),
      userName: String(get('USER_NAME') || get('user_name') || ''),
      directObjectsAccessed: parseObjectAccess(get('DIRECT_OBJECTS_ACCESSED') || get('direct_objects_accessed')),
      baseObjectsAccessed: parseObjectAccess(get('BASE_OBJECTS_ACCESSED') || get('base_objects_accessed')),
      objectsModified: parseObjectModification(get('OBJECTS_MODIFIED') || get('objects_modified')),
      policyName: get('POLICY_NAME') as string || get('policy_name') as string || undefined,
    };
  }

  /**
   * Format optimization context as a human-readable string for LLM prompts.
   */
  formatContextForPrompt(context: QueryOptimizationContext): string {
    const qh = context.queryHistory;
    const ah = context.accessHistory;

    const lines: string[] = [
      '## Query Execution Metrics',
      '',
      `- **Query ID:** ${qh.queryId}`,
      `- **Query Type:** ${qh.queryType}`,
      `- **Execution Status:** ${qh.executionStatus}`,
      `- **Warehouse:** ${qh.warehouseName} (${qh.warehouseSize})`,
      '',
      '### Timing (milliseconds)',
      `- Total Elapsed: ${qh.totalElapsedTime.toLocaleString()}ms`,
      `- Execution: ${qh.executionTime.toLocaleString()}ms`,
      `- Compilation: ${qh.compilationTime.toLocaleString()}ms`,
    ];

    if (qh.queuedProvisioningTime && qh.queuedProvisioningTime > 0) {
      lines.push(`- Queued (Provisioning): ${qh.queuedProvisioningTime.toLocaleString()}ms`);
    }
    if (qh.queuedOverloadTime && qh.queuedOverloadTime > 0) {
      lines.push(`- Queued (Overload): ${qh.queuedOverloadTime.toLocaleString()}ms`);
    }

    lines.push('', '### Data Metrics');
    lines.push(`- Bytes Scanned: ${this.formatBytes(qh.bytesScanned)}`);
    lines.push(`- Cache Hit Rate: ${(qh.percentageScanFromCache * 100).toFixed(1)}%`);
    lines.push(`- Partitions Scanned: ${qh.partitionsScanned.toLocaleString()} / ${qh.partitionsTotal.toLocaleString()}`);

    if (qh.partitionsTotal > 0) {
      const pruningEfficiency = ((qh.partitionsTotal - qh.partitionsScanned) / qh.partitionsTotal * 100).toFixed(1);
      lines.push(`- Partition Pruning: ${pruningEfficiency}% pruned`);
    }

    if (qh.bytesSpilledToLocalStorage > 0 || qh.bytesSpilledToRemoteStorage > 0) {
      lines.push('', '### Spilling (PERFORMANCE CONCERN)');
      if (qh.bytesSpilledToLocalStorage > 0) {
        lines.push(`- Spilled to Local: ${this.formatBytes(qh.bytesSpilledToLocalStorage)}`);
      }
      if (qh.bytesSpilledToRemoteStorage > 0) {
        lines.push(`- Spilled to Remote: ${this.formatBytes(qh.bytesSpilledToRemoteStorage)}`);
      }
    }

    if (ah) {
      lines.push('', '### Data Lineage');
      if (ah.directObjectsAccessed.length > 0) {
        lines.push('**Tables Read:**');
        for (const obj of ah.directObjectsAccessed.slice(0, 10)) {
          lines.push(`- ${obj.objectName} (${obj.objectDomain})`);
        }
        if (ah.directObjectsAccessed.length > 10) {
          lines.push(`- ... and ${ah.directObjectsAccessed.length - 10} more`);
        }
      }
      if (ah.objectsModified.length > 0) {
        lines.push('**Tables Modified:**');
        for (const obj of ah.objectsModified.slice(0, 5)) {
          lines.push(`- ${obj.objectName}`);
        }
      }
    }

    lines.push('', '## Original SQL', '```sql', qh.queryText, '```');

    return lines.join('\n');
  }

  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
  }

  /**
   * Clear the metadata cache.
   */
  clearCache(): void {
    this.cache.clear();
  }
}
