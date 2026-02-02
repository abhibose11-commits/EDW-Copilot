import * as vscode from 'vscode';
import { HoverContent } from './types';

export class SQLHoverProvider implements vscode.HoverProvider {
  private hoverContent: Map<string, HoverContent>;

  constructor() {
    this.hoverContent = this.buildHoverContent();
  }

  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken
  ): vscode.ProviderResult<vscode.Hover> {
    const wordRange = document.getWordRangeAtPosition(position);
    if (!wordRange) {
      return null;
    }

    const word = document.getText(wordRange).toUpperCase();
    const content = this.hoverContent.get(word);

    if (!content) {
      return null;
    }

    const markdown = this.buildMarkdown(content);
    return new vscode.Hover(markdown, wordRange);
  }

  private buildMarkdown(content: HoverContent): vscode.MarkdownString {
    const md = new vscode.MarkdownString();
    md.isTrusted = true;

    md.appendMarkdown(`**${content.keyword}**\n\n`);
    md.appendMarkdown(`${content.description}\n\n`);

    if (content.syntax) {
      md.appendMarkdown('**Syntax:**\n');
      md.appendCodeblock(content.syntax, 'sql');
    }

    if (content.example) {
      md.appendMarkdown('\n**Example:**\n');
      md.appendCodeblock(content.example, 'sql');
    }

    if (content.documentation) {
      md.appendMarkdown(`\n[Documentation](${content.documentation})`);
    }

    return md;
  }

  private buildHoverContent(): Map<string, HoverContent> {
    const content = new Map<string, HoverContent>();

    // Snowflake-specific keywords
    content.set('QUALIFY', {
      keyword: 'QUALIFY',
      description: 'Filters the results of window functions. Unique to Snowflake and similar to WHERE but operates after window function evaluation.',
      syntax: 'SELECT ... FROM ... QUALIFY <window_function_condition>',
      example: `SELECT *
FROM orders
QUALIFY ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date DESC) = 1`,
      documentation: 'https://docs.snowflake.com/en/sql-reference/constructs/qualify',
    });

    content.set('LATERAL', {
      keyword: 'LATERAL',
      description: 'Allows a subquery to reference columns from preceding tables in the FROM clause. Commonly used with FLATTEN.',
      syntax: 'SELECT ... FROM table1, LATERAL (SELECT ... FROM table1.column)',
      example: `SELECT t.id, f.value
FROM my_table t,
LATERAL FLATTEN(input => t.array_column) f`,
    });

    content.set('FLATTEN', {
      keyword: 'FLATTEN',
      description: 'Expands arrays or objects into rows. Essential for processing semi-structured data in Snowflake.',
      syntax: 'FLATTEN(input => <array_or_object>, [path], [outer], [recursive], [mode])',
      example: `SELECT value:name::string AS name
FROM my_table,
LATERAL FLATTEN(input => json_column)`,
      documentation: 'https://docs.snowflake.com/en/sql-reference/functions/flatten',
    });

    content.set('MERGE', {
      keyword: 'MERGE',
      description: 'Performs INSERT, UPDATE, and DELETE operations on a target table based on matching with a source. Ideal for SCD Type 1/2 patterns.',
      syntax: `MERGE INTO target USING source ON condition
WHEN MATCHED THEN UPDATE SET ...
WHEN NOT MATCHED THEN INSERT ...`,
      example: `MERGE INTO customers t
USING staging s ON t.id = s.id
WHEN MATCHED THEN UPDATE SET t.name = s.name
WHEN NOT MATCHED THEN INSERT (id, name) VALUES (s.id, s.name)`,
    });

    content.set('CLUSTER', {
      keyword: 'CLUSTER BY',
      description: 'Defines clustering keys for micro-partition optimization. Improves query performance for large tables.',
      syntax: 'ALTER TABLE table_name CLUSTER BY (column1, column2, ...)',
      example: `-- Add clustering
ALTER TABLE orders CLUSTER BY (order_date, customer_id);

-- Check clustering info
SELECT SYSTEM$CLUSTERING_INFORMATION('orders', '(order_date)')`,
      documentation: 'https://docs.snowflake.com/en/user-guide/tables-clustering-keys',
    });

    content.set('VARIANT', {
      keyword: 'VARIANT',
      description: 'A data type that can hold any JSON-compatible value. Used for semi-structured data like JSON, Avro, and Parquet.',
      syntax: 'column_name VARIANT',
      example: `CREATE TABLE events (
  id INT,
  data VARIANT
);

INSERT INTO events SELECT 1, PARSE_JSON('{"name": "test"}');

SELECT data:name::string FROM events;`,
    });

    content.set('OBJECT_CONSTRUCT', {
      keyword: 'OBJECT_CONSTRUCT',
      description: 'Creates a VARIANT object from key-value pairs.',
      syntax: 'OBJECT_CONSTRUCT(key1, value1, key2, value2, ...)',
      example: `SELECT OBJECT_CONSTRUCT(
  'name', customer_name,
  'email', email,
  'orders', order_count
) AS customer_json
FROM customers`,
    });

    content.set('ARRAY_AGG', {
      keyword: 'ARRAY_AGG',
      description: 'Aggregates values into an array. Useful for denormalization.',
      syntax: 'ARRAY_AGG([DISTINCT] expr) [WITHIN GROUP (ORDER BY ...)]',
      example: `SELECT
  customer_id,
  ARRAY_AGG(product_name) WITHIN GROUP (ORDER BY order_date) AS products
FROM orders
GROUP BY customer_id`,
    });

    content.set('LISTAGG', {
      keyword: 'LISTAGG',
      description: 'Concatenates values into a delimited string.',
      syntax: "LISTAGG([DISTINCT] expr [, delimiter]) [WITHIN GROUP (ORDER BY ...)]",
      example: `SELECT
  department,
  LISTAGG(employee_name, ', ') WITHIN GROUP (ORDER BY hire_date) AS employees
FROM staff
GROUP BY department`,
    });

    content.set('SAMPLE', {
      keyword: 'SAMPLE / TABLESAMPLE',
      description: 'Returns a random sample of rows from a table.',
      syntax: 'SELECT ... FROM table SAMPLE (percentage) [SEED(n)]',
      example: `-- 10% random sample
SELECT * FROM large_table SAMPLE (10);

-- Fixed number of rows
SELECT * FROM large_table SAMPLE (1000 ROWS);`,
    });

    content.set('COPY', {
      keyword: 'COPY INTO',
      description: 'Loads data from staged files into a table or unloads data from a table to a stage.',
      syntax: `COPY INTO table_name FROM @stage/path
FILE_FORMAT = (TYPE = ...)
[OPTIONS]`,
      example: `COPY INTO my_table
FROM @my_stage/data/
FILE_FORMAT = (TYPE = 'CSV' SKIP_HEADER = 1)
ON_ERROR = 'CONTINUE';`,
      documentation: 'https://docs.snowflake.com/en/sql-reference/sql/copy-into-table',
    });

    content.set('STREAM', {
      keyword: 'STREAM',
      description: 'Tracks DML changes (inserts, updates, deletes) on a table. Used for change data capture (CDC).',
      syntax: 'CREATE STREAM stream_name ON TABLE table_name',
      example: `CREATE STREAM orders_stream ON TABLE orders;

-- Check for changes
SELECT * FROM orders_stream WHERE METADATA$ACTION = 'INSERT';

-- Consume changes (resets stream)
INSERT INTO orders_history SELECT * FROM orders_stream;`,
      documentation: 'https://docs.snowflake.com/en/user-guide/streams',
    });

    content.set('TASK', {
      keyword: 'TASK',
      description: 'Schedules SQL statements to run at specified intervals or based on stream data availability.',
      syntax: `CREATE TASK task_name
SCHEDULE = 'USING CRON ...' | 'n MINUTE'
AS <sql_statement>`,
      example: `CREATE TASK daily_etl
WAREHOUSE = compute_wh
SCHEDULE = 'USING CRON 0 5 * * * UTC'
AS
INSERT INTO summary SELECT * FROM staging;

-- Enable the task
ALTER TASK daily_etl RESUME;`,
      documentation: 'https://docs.snowflake.com/en/user-guide/tasks-intro',
    });

    return content;
  }
}
