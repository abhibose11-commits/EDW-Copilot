import { SQLChunk, ChunkType } from './types';
import { logger } from '../utils/logger';

export interface ChunkingOptions {
  maxLinesPerChunk: number;
  overlapLines: number;
}

const DEFAULT_OPTIONS: ChunkingOptions = {
  maxLinesPerChunk: 2000,
  overlapLines: 100,
};

export class SQLChunker {
  private options: ChunkingOptions;

  constructor(options?: Partial<ChunkingOptions>) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  chunk(sql: string): SQLChunk[] {
    const lines = sql.split('\n');

    // If file is small enough, return as single chunk
    if (lines.length <= this.options.maxLinesPerChunk) {
      return [this.createChunk(sql, 1, lines.length, 'statement')];
    }

    logger.info(`Chunking large SQL file: ${lines.length} lines`);

    // Extract CTEs first - they need special handling
    const { ctes, mainQuery } = this.extractCTEs(sql);

    const chunks: SQLChunk[] = [];

    // Add CTEs as separate chunks
    for (const cte of ctes) {
      chunks.push(cte);
    }

    // Chunk the main query
    const mainQueryLines = mainQuery.split('\n');
    if (mainQueryLines.length > this.options.maxLinesPerChunk) {
      const mainChunks = this.chunkByStatements(mainQuery, ctes.map(c => c.name || ''));
      chunks.push(...mainChunks);
    } else if (mainQuery.trim()) {
      chunks.push(
        this.createChunk(
          mainQuery,
          this.findLineNumber(sql, mainQuery),
          this.findLineNumber(sql, mainQuery) + mainQueryLines.length - 1,
          'statement',
          ctes.map(c => c.name || '')
        )
      );
    }

    logger.info(`Created ${chunks.length} chunks`);
    return chunks;
  }

  private extractCTEs(sql: string): { ctes: SQLChunk[]; mainQuery: string } {
    const ctes: SQLChunk[] = [];

    // Match WITH clause and extract CTEs
    const withMatch = sql.match(/^(\s*WITH\s+)/i);
    if (!withMatch) {
      return { ctes: [], mainQuery: sql };
    }

    // Find CTE definitions
    const ctePattern = /(\w+)\s+AS\s*\(([\s\S]*?)\)(?:\s*,\s*|\s*(?=SELECT|INSERT|UPDATE|DELETE|MERGE))/gi;
    let match: RegExpExecArray | null;
    let lastIndex = withMatch[0].length;

    const sqlLower = sql.toLowerCase();
    const lines = sql.split('\n');

    while ((match = ctePattern.exec(sql)) !== null) {
      const cteName = match[1];
      const cteBody = match[2];
      const cteFullText = `${cteName} AS (${cteBody})`;

      const startLine = this.findLineNumber(sql, match[0]);
      const endLine = startLine + cteFullText.split('\n').length - 1;

      ctes.push({
        id: `cte-${cteName}`,
        content: cteFullText,
        startLine,
        endLine,
        dependencies: this.findDependencies(cteBody, ctes.map(c => c.name || '')),
        type: 'cte',
        name: cteName,
      });

      lastIndex = match.index + match[0].length;
    }

    // The main query is everything after the CTEs
    const mainQueryStart = sql.indexOf('SELECT', lastIndex);
    const mainQuery = mainQueryStart >= 0 ? sql.substring(mainQueryStart) : '';

    return { ctes, mainQuery };
  }

  private chunkByStatements(sql: string, cteDependencies: string[]): SQLChunk[] {
    const chunks: SQLChunk[] = [];
    const lines = sql.split('\n');

    // Split by statement boundaries (;)
    const statements = this.splitStatements(sql);

    let currentChunk = '';
    let currentStartLine = 1;
    let currentLines = 0;

    for (const statement of statements) {
      const stmtLines = statement.split('\n').length;

      if (currentLines + stmtLines > this.options.maxLinesPerChunk && currentChunk) {
        // Save current chunk and start new one
        chunks.push(
          this.createChunk(
            currentChunk,
            currentStartLine,
            currentStartLine + currentLines - 1,
            this.detectChunkType(currentChunk),
            cteDependencies
          )
        );

        // Start new chunk with overlap
        const overlapStart = Math.max(0, currentChunk.split('\n').length - this.options.overlapLines);
        const overlapLines = currentChunk.split('\n').slice(overlapStart);
        currentChunk = overlapLines.join('\n') + '\n' + statement;
        currentStartLine = currentStartLine + currentLines - this.options.overlapLines;
        currentLines = overlapLines.length + stmtLines;
      } else {
        currentChunk += (currentChunk ? '\n' : '') + statement;
        currentLines += stmtLines;
      }
    }

    // Add final chunk
    if (currentChunk.trim()) {
      chunks.push(
        this.createChunk(
          currentChunk,
          currentStartLine,
          currentStartLine + currentLines - 1,
          this.detectChunkType(currentChunk),
          cteDependencies
        )
      );
    }

    return chunks;
  }

  private splitStatements(sql: string): string[] {
    const statements: string[] = [];
    let current = '';
    let inString = false;
    let stringChar = '';
    let depth = 0;

    for (let i = 0; i < sql.length; i++) {
      const char = sql[i];
      const prevChar = i > 0 ? sql[i - 1] : '';

      // Handle string literals
      if ((char === "'" || char === '"') && prevChar !== '\\') {
        if (!inString) {
          inString = true;
          stringChar = char;
        } else if (char === stringChar) {
          inString = false;
        }
      }

      // Track parentheses depth
      if (!inString) {
        if (char === '(') {
          depth++;
        } else if (char === ')') {
          depth--;
        }
      }

      current += char;

      // Statement boundary
      if (char === ';' && !inString && depth === 0) {
        statements.push(current.trim());
        current = '';
      }
    }

    if (current.trim()) {
      statements.push(current.trim());
    }

    return statements;
  }

  private createChunk(
    content: string,
    startLine: number,
    endLine: number,
    type: ChunkType,
    dependencies: string[] = []
  ): SQLChunk {
    return {
      id: `chunk-${startLine}-${endLine}`,
      content,
      startLine,
      endLine,
      dependencies,
      type,
    };
  }

  private detectChunkType(sql: string): ChunkType {
    const trimmed = sql.trim().toUpperCase();

    if (trimmed.startsWith('CREATE PROCEDURE') || trimmed.startsWith('CREATE OR REPLACE PROCEDURE')) {
      return 'procedure';
    }
    if (trimmed.startsWith('CREATE FUNCTION') || trimmed.startsWith('CREATE OR REPLACE FUNCTION')) {
      return 'function';
    }
    if (trimmed.startsWith('CREATE VIEW') || trimmed.startsWith('CREATE OR REPLACE VIEW')) {
      return 'view';
    }
    if (trimmed.startsWith('CREATE TABLE') || trimmed.startsWith('CREATE OR REPLACE TABLE')) {
      return 'table';
    }
    if (trimmed.startsWith('WITH ')) {
      return 'cte';
    }

    return 'statement';
  }

  private findDependencies(sql: string, knownCTEs: string[]): string[] {
    const dependencies: string[] = [];

    for (const cteName of knownCTEs) {
      // Look for CTE references (not in quotes)
      const pattern = new RegExp(`\\b${cteName}\\b`, 'gi');
      if (pattern.test(sql)) {
        dependencies.push(cteName);
      }
    }

    return [...new Set(dependencies)];
  }

  private findLineNumber(fullSql: string, substring: string): number {
    const index = fullSql.indexOf(substring);
    if (index === -1) {
      return 1;
    }

    const beforeText = fullSql.substring(0, index);
    return beforeText.split('\n').length;
  }

  needsChunking(sql: string): boolean {
    return sql.split('\n').length > this.options.maxLinesPerChunk;
  }

  getChunkCount(sql: string): number {
    const lines = sql.split('\n').length;
    if (lines <= this.options.maxLinesPerChunk) {
      return 1;
    }

    // Estimate based on line count
    const effectiveChunkSize = this.options.maxLinesPerChunk - this.options.overlapLines;
    return Math.ceil(lines / effectiveChunkSize);
  }
}
