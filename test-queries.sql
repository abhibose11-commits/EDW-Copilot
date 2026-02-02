-- ============================================
-- EDW Copilot Test Queries
-- ============================================
-- Use these queries to test the extension features:
--   Ctrl+Shift+A - Analyze Query
--   Ctrl+Shift+O - Optimize Query
--   Ctrl+Shift+F - Format SQL
-- ============================================

-- Test 1: HW001 - Missing Table Prefix (should flag)
CREATE TABLE customer_orders (
    id NUMBER,
    customer_name VARCHAR(100)
);

-- Test 2: HW002 - camelCase Column Names (should flag)
CREATE TABLE STG_ORDERS (
    orderId NUMBER,
    customerName VARCHAR(100),
    orderDate DATE
);

-- Test 3: HW003 - Missing Audit Columns (should flag for DWH_ tables)
CREATE TABLE DWH_PRODUCTS (
    product_id NUMBER,
    product_name VARCHAR(200),
    price DECIMAL(10,2)
);

-- Test 4: HW004 - Transaction without BEGIN/COMMIT (should flag)
INSERT INTO STG_ORDERS (order_id, customer_id)
VALUES (1001, 5001);

-- Test 5: PII Detection - SSN (should classify as RESTRICTED)
SELECT
    employee_name,
    '123-45-6789' as ssn,
    'john.doe@honeywell.com' as email
FROM employees
WHERE status = 'active';

-- Test 6: PII Detection - Credit Card (should classify as RESTRICTED)
SELECT
    customer_name,
    '4111-1111-1111-1111' as credit_card
FROM customers;

-- Test 7: PII Detection - Employee ID (should classify as CONFIDENTIAL)
SELECT
    emp_name,
    'AB123456' as employee_id
FROM hr_data;

-- Test 8: Complex CTE Query (test chunking for analysis)
WITH active_customers AS (
    SELECT customer_id, customer_name
    FROM DWH_CUSTOMERS
    WHERE status = 'ACTIVE'
),
recent_orders AS (
    SELECT order_id, customer_id, order_total
    FROM FACT_ORDERS
    WHERE order_date > DATEADD(month, -3, CURRENT_DATE())
),
customer_totals AS (
    SELECT
        ac.customer_id,
        ac.customer_name,
        SUM(ro.order_total) as total_spend
    FROM active_customers ac
    JOIN recent_orders ro ON ac.customer_id = ro.customer_id
    GROUP BY ac.customer_id, ac.customer_name
)
SELECT * FROM customer_totals
ORDER BY total_spend DESC;

-- Test 9: Query needing optimization (SELECT *)
SELECT * FROM DWH_LARGE_TABLE WHERE region = 'US';

-- Test 10: Properly formatted query (should pass most checks)
CREATE OR REPLACE TABLE STG_EMPLOYEE_DATA (
    employee_id NUMBER NOT NULL,
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    hire_date DATE,
    department_code VARCHAR(10),
    created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP(),
    updated_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP(),
    created_by VARCHAR(255) DEFAULT CURRENT_USER(),
    updated_by VARCHAR(255) DEFAULT CURRENT_USER()
);
