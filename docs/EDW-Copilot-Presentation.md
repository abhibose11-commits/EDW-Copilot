# EDW Copilot
## AI-Powered SQL Assistant for Snowflake Data Engineering

**Honeywell Enterprise Data Warehouse Team**

---

# Agenda

1. Problem Statement & Objectives
2. Solution Overview
3. Architecture & Design
4. Key Features Demo
5. Query ID Optimization Deep Dive
6. Technology Stack
7. Current Status & Roadmap
8. Open Questions & Discussion

---

# Problem Statement

## Current Challenges

| Challenge | Impact |
|-----------|--------|
| **SQL Quality Inconsistency** | Varied coding standards across teams lead to maintenance issues |
| **Performance Issues** | Unoptimized queries cause warehouse credit overruns |
| **Manual Code Reviews** | Time-consuming, inconsistent feedback |
| **Knowledge Silos** | Snowflake best practices not widely shared |
| **Debugging Complexity** | Hard to identify root cause of slow queries |

## Business Impact
- Increased Snowflake compute costs
- Delayed data pipeline delivery
- Developer productivity loss
- Technical debt accumulation

---

# Objectives

## Primary Goals

1. **Automate SQL Quality Checks**
   - Enforce Honeywell coding standards automatically
   - Provide real-time feedback in VS Code

2. **AI-Powered Query Optimization**
   - Leverage LLMs (Cortex, Ollama) for intelligent suggestions
   - Use actual execution metrics for data-driven optimization

3. **Seamless Developer Experience**
   - Integrate directly into existing VS Code workflow
   - Minimize context switching

4. **Enterprise-Grade Security**
   - Sensitivity-aware routing (no PII to external LLMs)
   - OAuth integration with Azure AD

---

# Solution Overview

## EDW Copilot

```
+--------------------------------------------------+
|                   VS Code IDE                     |
|  +--------------------------------------------+  |
|  |           EDW Copilot Extension            |  |
|  |  +--------+  +--------+  +-------------+   |  |
|  |  |Analyze |  |Optimize|  |Query ID Opt |   |  |
|  |  +--------+  +--------+  +-------------+   |  |
|  +--------------------------------------------+  |
+--------------------------------------------------+
          |              |              |
          v              v              v
    +-----------+  +-----------+  +-----------+
    | Standards |  | LLM       |  | Snowflake |
    | Checker   |  | Gateway   |  | Metadata  |
    +-----------+  +-----------+  +-----------+
                         |
         +---------------+---------------+
         v               v               v
    +---------+    +---------+    +---------+
    | Cortex  |    | Ollama  |    | Claude  |
    | (Cloud) |    | (Local) |    | (Cloud) |
    +---------+    +---------+    +---------+
```

---

# Architecture Overview

## High-Level Components

```
+-------------------------------------------------------------------+
|                        VS Code Extension                           |
+-------------------------------------------------------------------+
|  UI Layer                                                          |
|  +------------------+  +-------------------+  +-----------------+  |
|  | Assistant Panel  |  | Recommendations   |  | Status Bar      |  |
|  | (Webview)        |  | (Tree View)       |  |                 |  |
|  +------------------+  +-------------------+  +-----------------+  |
+-------------------------------------------------------------------+
|  Command Layer                                                     |
|  +----------+ +----------+ +----------+ +----------------------+   |
|  | Analyze  | | Optimize | | Format   | | Optimize by Query ID |   |
|  +----------+ +----------+ +----------+ +----------------------+   |
+-------------------------------------------------------------------+
|  Service Layer                                                     |
|  +-------------+ +-------------+ +------------------+              |
|  | Standards   | | Query       | | Query Metadata   |              |
|  | Checker     | | Analyzer    | | Service          |              |
|  +-------------+ +-------------+ +------------------+              |
+-------------------------------------------------------------------+
|  LLM Gateway                                                       |
|  +-------------------+  +--------------------+  +----------------+ |
|  | Sensitivity       |  | Provider           |  | Response       | |
|  | Classifier        |  | Router             |  | Cache          | |
|  +-------------------+  +--------------------+  +----------------+ |
+-------------------------------------------------------------------+
|  LLM Providers                                                     |
|  +--------+  +---------------+  +--------+  +------------------+   |
|  | Cortex |  | Cortex Agent  |  | Ollama |  | Claude (Future)  |   |
|  +--------+  +---------------+  +--------+  +------------------+   |
+-------------------------------------------------------------------+
|  Connection Layer                                                  |
|  +--------------------+  +---------------+  +------------------+   |
|  | Connection Manager |  | Query Executor|  | OAuth Provider   |   |
|  +--------------------+  +---------------+  +------------------+   |
+-------------------------------------------------------------------+
```

---

# Feature 1: Standards Checking

## Automatic SQL Quality Enforcement

### How It Works
1. Developer opens/edits SQL file
2. Extension automatically analyzes code
3. Violations shown as inline diagnostics (squiggly lines)
4. Recommendations appear in sidebar panel

### Standards Enforced
- **Naming Conventions**: snake_case, proper prefixes (stg_, dim_, fact_)
- **Audit Columns**: created_at, updated_at, etl_batch_id
- **SQL Best Practices**: Explicit column lists, proper JOINs
- **Performance Rules**: QUALIFY vs ROW_NUMBER subquery

### Demo
```sql
-- Before: Violations detected
SELECT * FROM orders WHERE order_date > '2024-01-01'

-- After: Standards compliant
SELECT
    order_id,
    customer_id,
    order_date,
    total_amount
FROM stg_orders
WHERE order_date > '2024-01-01'
```

**Keyboard Shortcut**: `Ctrl+Shift+A`

---

# Feature 2: AI-Powered Analysis

## LLM-Based Query Understanding

### Capabilities
- **Performance Analysis**: Identify bottlenecks, suggest optimizations
- **Code Explanation**: Plain English explanation of complex queries
- **Best Practice Suggestions**: Snowflake-specific recommendations
- **Security Review**: Identify potential vulnerabilities

### LLM Provider Selection (Sensitivity-Based)

| Data Sensitivity | Allowed Providers | Rationale |
|-----------------|-------------------|-----------|
| Public | Cortex, Claude, Ollama | No restrictions |
| Internal | Cortex, Ollama | Keep within Snowflake/local |
| Confidential | Cortex, Ollama | No external cloud APIs |
| Restricted | Ollama only | Local processing only |

**Keyboard Shortcut**: `Ctrl+Shift+O` (Optimize)

---

# Feature 3: Query ID Optimization (NEW)

## Data-Driven Query Optimization

### The Problem
- Generic optimization advice doesn't consider actual execution
- Hard to know which queries need optimization most
- Performance issues discovered too late

### The Solution
Optimize queries using **actual execution metrics** from Snowflake:

```
User enters Query ID (e.g., 01b37a4f-0201-a5f1-0000-00001f0b1234)
                |
                v
+----------------------------------+
| QueryMetadataService             |
| - QUERY_HISTORY_BY_SESSION()     | <-- Instant (current session)
| - ACCOUNT_USAGE.QUERY_HISTORY    | <-- 45-min latency (historical)
| - ACCOUNT_USAGE.ACCESS_HISTORY   | <-- Data lineage (Enterprise)
+----------------------------------+
                |
                v
+----------------------------------+
| Execution Metrics Extracted      |
| - Total elapsed time             |
| - Bytes scanned                  |
| - Partition pruning efficiency   |
| - Spilling to storage            |
| - Cache hit rate                 |
| - Data lineage                   |
+----------------------------------+
                |
                v
+----------------------------------+
| Cortex Agent Provider            |
| - Builds optimization prompt     |
| - Includes execution context     |
| - Returns actionable suggestions |
+----------------------------------+
                |
                v
+----------------------------------+
| Output                           |
| - Root cause analysis            |
| - Prioritized recommendations    |
| - Optimized SQL                  |
| - Expected performance impact    |
+----------------------------------+
```

**Keyboard Shortcut**: `Ctrl+Shift+Q`

---

# Query ID Optimization: Metrics Used

## From QUERY_HISTORY

| Metric | What It Tells Us |
|--------|------------------|
| `TOTAL_ELAPSED_TIME` | Overall query duration |
| `EXECUTION_TIME` | Time spent executing |
| `COMPILATION_TIME` | Query planning overhead |
| `BYTES_SCANNED` | Data volume processed |
| `PERCENTAGE_SCANNED_FROM_CACHE` | Cache efficiency |
| `PARTITIONS_SCANNED` vs `PARTITIONS_TOTAL` | Partition pruning effectiveness |
| `BYTES_SPILLED_TO_LOCAL_STORAGE` | Memory pressure indicator |
| `BYTES_SPILLED_TO_REMOTE_STORAGE` | Severe memory pressure |
| `WAREHOUSE_SIZE` | Resource allocation |

## From ACCESS_HISTORY (Enterprise Edition)

| Metric | What It Tells Us |
|--------|------------------|
| `DIRECT_OBJECTS_ACCESSED` | Tables/views read |
| `BASE_OBJECTS_ACCESSED` | Underlying tables (views resolved) |
| `OBJECTS_MODIFIED` | Tables written to |

---

# Query ID Optimization: Example

## Input: Query ID `01b37a4f-0201-a5f1-0000-00001f0b1234`

### Extracted Metrics
```
Total Elapsed Time: 45,230ms
Bytes Scanned: 2.4 GB
Cache Hit Rate: 12%
Partitions Scanned: 1,847 / 2,000 (7.6% pruned)
Bytes Spilled to Local: 512 MB
Warehouse: COMPUTE_WH (MEDIUM)
```

### AI Analysis Output
```
## Root Cause Analysis
The query is scanning 92% of partitions, indicating poor partition
pruning. Combined with 512MB spilling, this suggests the warehouse
is undersized for the data volume.

## Recommendations
1. **Add clustering key on `order_date`** - Currently scanning
   1,847 of 2,000 partitions
2. **Add filter pushdown** - Move date filter earlier in query
3. **Consider LARGE warehouse** - 512MB spilling indicates memory
   pressure

## Expected Impact
- 60-70% reduction in bytes scanned
- Elimination of spilling
- Estimated 3-4x speedup
```

---

# Technology Stack

## Core Technologies

| Component | Technology | Purpose |
|-----------|------------|---------|
| Extension | VS Code Extension API | IDE integration |
| Language | TypeScript | Type-safe development |
| Build | esbuild | Fast bundling |
| LLM | Snowflake Cortex | Cloud AI (in-Snowflake) |
| LLM | Ollama | Local AI (privacy) |
| Database | Snowflake | Data platform |
| Auth | Azure AD OAuth | Enterprise authentication |

## Key Libraries

- `snowflake-sdk`: Snowflake connectivity
- `vscode`: VS Code extension API

## File Structure
```
src/
├── analysis/          # Query analysis engine
├── auth/              # OAuth, token management
├── commands/          # VS Code commands
├── connection/        # Snowflake connection
├── llm/               # LLM gateway & providers
│   ├── providers/     # Cortex, Ollama, Claude
│   └── sensitivity/   # Data classification
├── services/          # Business logic services
├── standards/         # SQL standards checker
├── ui/                # Webview, panels, status bar
└── utils/             # Logger, config, errors
```

---

# Current Status

## Implemented Features

| Feature | Status | Notes |
|---------|--------|-------|
| Standards Checking | Complete | Working with SQLFluff rules |
| Inline Diagnostics | Complete | Squiggly lines in editor |
| Recommendations Panel | Complete | Sidebar tree view |
| LLM Gateway | Complete | Multi-provider routing |
| Ollama Integration | Complete | Local LLM support |
| Cortex Integration | Complete | Via SQL function |
| Query ID Optimization | Complete | Dual-source metadata |
| Sensitivity Routing | Partial | Classification done, routing needs testing |
| Snowflake Connection | Partial | OAuth flow has URI issues |
| Assistant Webview | Partial | Built, needs connection fix |

## Known Issues

1. **URI Error on Activation**: ConnectionManager/StatusBarManager initialization issue
2. **Missing ConfigManager Method**: `getCortexAgentConfig()` not implemented
3. **No Test Coverage**: New Query ID optimization untested

---

# Roadmap

## Phase 1: Stabilization (Current)
- [ ] Fix URI errors in full extension
- [ ] Add `getCortexAgentConfig()` to ConfigManager
- [ ] Unit tests for new components
- [ ] Integration testing with Snowflake

## Phase 2: Enhanced Features
- [ ] Query history dropdown (recent Query IDs)
- [ ] Side-by-side diff view for optimizations
- [ ] "Apply optimization" workflow
- [ ] Batch optimization for multiple queries

## Phase 3: Advanced Capabilities
- [ ] Query cost estimation
- [ ] Automated scheduling of expensive queries
- [ ] Team-wide recommendations dashboard
- [ ] Integration with CI/CD pipelines

---

# Open Questions for Discussion

## Architecture Decisions

1. **Full Extension vs Minimal Extension**
   - Currently using minimal (Ollama-only) due to URI errors
   - Trade-off: Full features vs stability
   - **Question**: Should we invest time fixing full extension or enhance minimal?

2. **Cortex Complete vs Cortex Agent**
   - Currently using Cortex Complete (SQL function)
   - Cortex Agent offers multi-step reasoning but requires REST API
   - **Question**: Is the complexity of Cortex Agent justified?

3. **Local-First vs Cloud-First**
   - Ollama provides privacy but requires local setup
   - Cortex is seamless but requires Snowflake connection
   - **Question**: What's the default developer experience we want?

---

# Open Questions (continued)

## Security Considerations

4. **SQL Injection in Cortex Calls**
   - Current implementation uses string interpolation
   - Parameterized queries needed for production
   - **Question**: What's the security review process?

5. **Sensitive Data Logging**
   - Query IDs are logged; query text may be too
   - **Question**: What's the logging policy for Honeywell?

## UX Considerations

6. **45-Minute Latency**
   - ACCOUNT_USAGE has 45-min delay
   - Dual-source helps but doesn't eliminate issue
   - **Question**: Is this acceptable for production use?

7. **Snowflake Edition Requirements**
   - ACCESS_HISTORY requires Enterprise Edition
   - **Question**: Do all teams have Enterprise?

---

# Demo

## Live Demonstration

1. **Standards Checking** (`Ctrl+Shift+A`)
   - Open test-queries.sql
   - Show inline violations
   - Show recommendations panel

2. **AI Optimization** (`Ctrl+Shift+O`)
   - Select poorly-optimized query
   - Show LLM suggestions
   - Show diff view option

3. **Query ID Optimization** (`Ctrl+Shift+Q`)
   - Enter real Query ID from Snowflake
   - Show execution metrics extraction
   - Show data-driven recommendations

---

# Appendix A: Installation

## Prerequisites
- VS Code 1.85+
- Node.js 18+
- Ollama (for local LLM) - Optional
- Snowflake account (for Cortex/Query ID features)

## Installation Steps
```bash
# Clone repository
git clone <repo-url>
cd EDW-Copilot

# Install dependencies
npm install

# Build extension
npm run build

# Install in VS Code
# Press F5 to launch Extension Development Host
```

## Configuration
```json
// settings.json
{
  "edwCopilot.localLlama.endpoint": "http://localhost:11434",
  "edwCopilot.localLlama.model": "codellama:13b",
  "edwCopilot.snowflake.account": "xy12345.us-east-1",
  "edwCopilot.cortexAgent.model": "claude-3-5-sonnet"
}
```

---

# Appendix B: Key Files Reference

## New Files for Query ID Optimization

| File | Purpose |
|------|---------|
| `src/services/query-metadata-service.ts` | Fetches QUERY_HISTORY, ACCESS_HISTORY |
| `src/llm/providers/cortex-agent-provider.ts` | Cortex Agent with optimization prompts |
| `src/commands/optimize-by-query-id.ts` | Command handler with validation |

## Modified Files

| File | Changes |
|------|---------|
| `src/llm/types.ts` | Added QueryHistoryRecord, PerformanceImpact types |
| `src/llm/llm-gateway.ts` | Added optimizeByQueryId() method |
| `src/ui/assistant-webview.ts` | Added Query ID input section |
| `src/commands/index.ts` | Registered new command |
| `package.json` | Added command, keybinding, settings |

---

# Appendix C: Metrics Deep Dive

## Partition Pruning Analysis

```sql
-- From QUERY_HISTORY
PARTITIONS_SCANNED: 1847
PARTITIONS_TOTAL: 2000

-- Pruning Efficiency
Pruned: (2000 - 1847) / 2000 = 7.6%

-- Interpretation
< 50% pruned = Poor (add clustering key)
50-80% pruned = Acceptable
> 80% pruned = Good
```

## Spilling Analysis

```sql
-- From QUERY_HISTORY
BYTES_SPILLED_TO_LOCAL_STORAGE: 536870912 (512 MB)
BYTES_SPILLED_TO_REMOTE_STORAGE: 0

-- Interpretation
Local spilling only = Consider LARGE warehouse
Remote spilling = Definitely need larger warehouse or query restructure
```

---

# Thank You

## Questions?

### Contact
- **Team**: Enterprise Data Warehouse
- **Repository**: [GitHub/Azure DevOps link]
- **Documentation**: [Confluence link]

### Next Steps
1. Review feedback from this presentation
2. Prioritize open questions
3. Create tickets for Phase 2 items
4. Schedule follow-up demo after fixes

---

# Backup Slides

## SQL Injection Fix (Technical)

```typescript
// Current (vulnerable)
const sql = `SELECT SNOWFLAKE.CORTEX.COMPLETE('${model}', '${escapedPrompt}')`;

// Proposed fix
const sql = `SELECT SNOWFLAKE.CORTEX.COMPLETE(?, ?)`;
const binds = [model, prompt];
await client.execute(sql, binds);
```

## Cache Implementation

```typescript
// Current: No size limit
private cache: Map<string, CacheEntry> = new Map();

// Proposed: LRU cache with max size
import LRU from 'lru-cache';
private cache = new LRU<string, CacheEntry>({
  max: 100,
  ttl: 1000 * 60 * 5 // 5 minutes
});
```
