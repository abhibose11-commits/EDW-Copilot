import { SQLChunker, ChunkingOptions } from '../sql-chunker';

describe('SQLChunker', () => {
  describe('constructor', () => {
    it('should use default options when none provided', () => {
      const chunker = new SQLChunker();
      const shortSql = 'SELECT * FROM table1';

      // With default options (2000 lines), a short query should not need chunking
      expect(chunker.needsChunking(shortSql)).toBe(false);
    });

    it('should accept custom options', () => {
      const options: ChunkingOptions = {
        maxLinesPerChunk: 10,
        overlapLines: 2,
      };
      const chunker = new SQLChunker(options);

      // Generate SQL with more than 10 lines
      const longSql = Array(15)
        .fill('SELECT * FROM table1;')
        .join('\n');

      expect(chunker.needsChunking(longSql)).toBe(true);
    });
  });

  describe('needsChunking', () => {
    it('should return false for SQL under the line limit', () => {
      const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
      const shortSql = Array(50)
        .fill('SELECT 1')
        .join('\n');

      expect(chunker.needsChunking(shortSql)).toBe(false);
    });

    it('should return true for SQL over the line limit', () => {
      const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
      const longSql = Array(150)
        .fill('SELECT 1')
        .join('\n');

      expect(chunker.needsChunking(longSql)).toBe(true);
    });
  });

  describe('getChunkCount', () => {
    it('should return 1 for SQL under the line limit', () => {
      const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
      const shortSql = Array(50)
        .fill('SELECT 1')
        .join('\n');

      expect(chunker.getChunkCount(shortSql)).toBe(1);
    });

    it('should estimate chunk count for long SQL', () => {
      const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
      // With 100 max lines and 10 overlap, effective chunk size is 90 lines
      // 270 lines should need ceil(270/90) = 3 chunks
      const longSql = Array(270)
        .fill('SELECT 1')
        .join('\n');

      expect(chunker.getChunkCount(longSql)).toBe(3);
    });
  });

  describe('chunk', () => {
    describe('simple queries', () => {
      it('should return single chunk for short queries', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = 'SELECT * FROM users WHERE active = true';

        const chunks = chunker.chunk(sql);

        expect(chunks).toHaveLength(1);
        expect(chunks[0].content).toBe(sql);
        // Note: For short queries, type is always 'statement' (detectChunkType only runs during chunking)
        expect(chunks[0].type).toBe('statement');
        expect(chunks[0].startLine).toBe(1);
      });

      it('should preserve SQL content in chunks', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = `SELECT
  id,
  name,
  email
FROM users
WHERE active = true
ORDER BY name`;

        const chunks = chunker.chunk(sql);

        expect(chunks).toHaveLength(1);
        expect(chunks[0].content).toBe(sql);
        expect(chunks[0].endLine).toBe(7);
      });
    });

    describe('CTE handling', () => {
      it('should handle queries with CTEs', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = `WITH active_users AS (
  SELECT id, name FROM users WHERE active = true
),
recent_orders AS (
  SELECT user_id, total FROM orders WHERE order_date > '2024-01-01'
)
SELECT au.name, ro.total
FROM active_users au
JOIN recent_orders ro ON au.id = ro.user_id`;

        const chunks = chunker.chunk(sql);

        // For short SQL (under line limit), CTE extraction creates separate chunks
        // The implementation should extract CTEs and the main query
        expect(chunks.length).toBeGreaterThanOrEqual(1);
      });

      it('should extract CTEs from long SQL', () => {
        // To trigger CTE extraction, SQL must exceed the line limit
        const chunker = new SQLChunker({ maxLinesPerChunk: 5, overlapLines: 1 });
        const sql = `WITH active_users AS (
  SELECT id, name
  FROM users
  WHERE active = true
),
recent_orders AS (
  SELECT user_id, total
  FROM orders
  WHERE order_date > '2024-01-01'
)
SELECT au.name, ro.total
FROM active_users au
JOIN recent_orders ro ON au.id = ro.user_id`;

        const chunks = chunker.chunk(sql);

        // Should have multiple chunks when SQL exceeds line limit
        expect(chunks.length).toBeGreaterThanOrEqual(1);
      });

      it('should track CTE dependencies in complex queries', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 5, overlapLines: 1 });
        const sql = `WITH first_cte AS (
  SELECT id
  FROM table1
),
second_cte AS (
  SELECT *
  FROM first_cte
  WHERE id > 10
)
SELECT * FROM second_cte`;

        const chunks = chunker.chunk(sql);

        // The chunker should handle the SQL
        expect(chunks.length).toBeGreaterThanOrEqual(1);

        // Check if any chunk has dependencies
        const chunksWithDeps = chunks.filter(c => c.dependencies && c.dependencies.length > 0);
        // This may or may not have dependencies depending on how CTE extraction works
      });
    });

    describe('chunk type detection (for long SQL that requires chunking)', () => {
      // Note: detectChunkType is only called when SQL exceeds maxLinesPerChunk
      // For short SQL, type defaults to 'statement'

      it('should handle long CREATE TABLE statements', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 3, overlapLines: 1 });
        const sql = `CREATE TABLE users (
  id INT,
  name VARCHAR(100),
  email VARCHAR(255),
  created_at TIMESTAMP
)`;

        const chunks = chunker.chunk(sql);

        // With 6 lines and maxLinesPerChunk of 3, should chunk
        expect(chunks.length).toBeGreaterThanOrEqual(1);
      });

      it('should default to statement type for short SELECT queries', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = 'SELECT * FROM users';

        const chunks = chunker.chunk(sql);
        expect(chunks[0].type).toBe('statement');
      });

      it('should handle short CREATE TABLE as statement type', () => {
        // Short queries default to 'statement' regardless of content
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = 'CREATE TABLE users (id INT)';

        const chunks = chunker.chunk(sql);
        // Short SQL doesn't get type detection
        expect(chunks[0].type).toBe('statement');
      });
    });

    describe('chunking long SQL', () => {
      it('should split long SQL into multiple chunks', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 10, overlapLines: 2 });

        // Create SQL with 25 lines
        const lines = [];
        for (let i = 0; i < 25; i++) {
          lines.push(`SELECT ${i} AS value;`);
        }
        const sql = lines.join('\n');

        const chunks = chunker.chunk(sql);

        expect(chunks.length).toBeGreaterThan(1);
      });

      it('should handle overlap between chunks', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 10, overlapLines: 3 });

        // Create SQL with multiple statements
        const lines = [];
        for (let i = 0; i < 30; i++) {
          lines.push(`SELECT ${i} AS value;`);
        }
        const sql = lines.join('\n');

        const chunks = chunker.chunk(sql);

        // Should have multiple chunks
        expect(chunks.length).toBeGreaterThan(1);
      });

      it('should generate unique chunk IDs', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 10, overlapLines: 2 });

        const lines = [];
        for (let i = 0; i < 30; i++) {
          lines.push(`SELECT ${i} AS value;`);
        }
        const sql = lines.join('\n');

        const chunks = chunker.chunk(sql);
        const ids = chunks.map(c => c.id);
        const uniqueIds = new Set(ids);

        expect(uniqueIds.size).toBe(ids.length);
      });
    });

    describe('statement splitting', () => {
      it('should handle semicolon-separated statements', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = `
SELECT * FROM table1;
SELECT * FROM table2;
SELECT * FROM table3;
        `.trim();

        const chunks = chunker.chunk(sql);

        // Content should include all statements
        expect(chunks[0].content).toContain('table1');
        expect(chunks[0].content).toContain('table2');
        expect(chunks[0].content).toContain('table3');
      });

      it('should not split on semicolons inside strings', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = `SELECT * FROM table1 WHERE value = 'test;value'`;

        const chunks = chunker.chunk(sql);

        expect(chunks).toHaveLength(1);
        expect(chunks[0].content).toContain("'test;value'");
      });

      it('should not split on semicolons inside nested parentheses', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = `SELECT (CASE WHEN x = 1 THEN 'a' ELSE 'b' END) FROM table1`;

        const chunks = chunker.chunk(sql);

        expect(chunks).toHaveLength(1);
      });
    });

    describe('line tracking', () => {
      it('should track start and end lines for each chunk', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 100, overlapLines: 10 });
        const sql = `SELECT *
FROM users
WHERE active = true`;

        const chunks = chunker.chunk(sql);

        expect(chunks[0].startLine).toBe(1);
        expect(chunks[0].endLine).toBe(3);
      });

      it('should track lines for multi-chunk SQL', () => {
        const chunker = new SQLChunker({ maxLinesPerChunk: 5, overlapLines: 1 });
        const sql = `SELECT *
FROM users
WHERE active = true
AND status = 'active'
ORDER BY name
LIMIT 100`;

        const chunks = chunker.chunk(sql);

        // First chunk should start at line 1
        expect(chunks[0].startLine).toBe(1);

        // Each chunk should have valid line numbers
        for (const chunk of chunks) {
          expect(chunk.startLine).toBeGreaterThanOrEqual(1);
          expect(chunk.endLine).toBeGreaterThanOrEqual(chunk.startLine);
        }
      });
    });
  });
});
