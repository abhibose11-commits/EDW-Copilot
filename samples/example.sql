-- Sample SQL for testing EDW Copilot
-- This file demonstrates various patterns that the extension can analyze and optimize

-- Example 1: Basic SELECT with potential optimization opportunities
SELECT *
FROM orders o
LEFT JOIN customers c ON o.customer_id = c.id
WHERE o.order_date > '2024-01-01'
ORDER BY o.order_date DESC;

-- Example 2: CTE pattern following Honeywell standards
WITH recent_orders AS (
    SELECT
        customer_id,
        COUNT(*) as order_count,
        SUM(total_amount) as total_spent
    FROM dim_orders
    WHERE order_date >= DATEADD(month, -3, CURRENT_DATE())
    GROUP BY customer_id
),
customer_segments AS (
    SELECT
        customer_id,
        order_count,
        total_spent,
        CASE
            WHEN total_spent > 10000 THEN 'VIP'
            WHEN total_spent > 5000 THEN 'Premium'
            ELSE 'Standard'
        END as segment
    FROM recent_orders
)
SELECT
    c.customer_name,
    cs.segment,
    cs.order_count,
    cs.total_spent
FROM customer_segments cs
JOIN dim_customers c ON cs.customer_id = c.customer_id
ORDER BY cs.total_spent DESC;

-- Example 3: MERGE statement (SCD Type 1 pattern)
MERGE INTO dim_products t
USING stg_products s
    ON t.product_id = s.product_id
WHEN MATCHED THEN
    UPDATE SET
        t.product_name = s.product_name,
        t.category = s.category,
        t.price = s.price,
        t.updated_at = CURRENT_TIMESTAMP()
WHEN NOT MATCHED THEN
    INSERT (product_id, product_name, category, price, created_at, updated_at)
    VALUES (s.product_id, s.product_name, s.category, s.price, CURRENT_TIMESTAMP(), CURRENT_TIMESTAMP());

-- Example 4: Window functions with QUALIFY
SELECT
    customer_id,
    order_id,
    order_date,
    total_amount,
    ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date DESC) as order_rank
FROM fact_orders
QUALIFY order_rank <= 5;

-- Example 5: JSON handling with FLATTEN
SELECT
    event_id,
    event_timestamp,
    f.value:action::string as action,
    f.value:details::variant as details
FROM raw_events,
LATERAL FLATTEN(input => event_data:actions) f
WHERE event_timestamp >= CURRENT_DATE() - 7;

-- Example 6: Incremental load pattern
SET high_watermark = (SELECT COALESCE(MAX(updated_at), '1900-01-01'::TIMESTAMP) FROM dim_employees);

INSERT INTO dim_employees (employee_id, first_name, last_name, email, department, updated_at)
SELECT
    employee_id,
    first_name,
    last_name,
    email,
    department,
    updated_at
FROM stg_employees
WHERE updated_at > $high_watermark;
