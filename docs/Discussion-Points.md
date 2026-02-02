# EDW Copilot - Key Discussion Points

## Executive Summary

EDW Copilot is a VS Code extension that provides AI-powered SQL assistance for Snowflake development. It combines automated standards checking with LLM-based query optimization, including a new feature that uses actual query execution metrics for data-driven recommendations.

---

## What's Working Well

1. **Standards Checking** - Automated, real-time, integrated into editor
2. **Multi-Provider LLM** - Flexible: Cortex (cloud), Ollama (local)
3. **Query ID Optimization** - Uses real execution data, not just static analysis
4. **Dual-Source Metadata** - Handles 45-min ACCOUNT_USAGE latency gracefully

---

## Critical Decisions Needed

### 1. Extension Architecture

**Current State**: Using "minimal" extension (Ollama-only) due to URI errors in full version

**Options**:
| Option | Pros | Cons |
|--------|------|------|
| A. Fix full extension | All features work, Snowflake connection | Time investment, complexity |
| B. Enhance minimal | Stable, works now | No Snowflake connection, limited features |
| C. Rebuild full extension | Clean architecture | Significant time investment |

**Recommendation**: Option A - Fix the URI errors (they're isolated to StatusBarManager initialization)

**Question for team**: How much time can we invest in fixing vs shipping something?

---

### 2. Cortex Complete vs Cortex Agent

**Current**: Using Cortex Complete (SQL function)
```sql
SELECT SNOWFLAKE.CORTEX.COMPLETE('model', 'prompt')
```

**Alternative**: Cortex Agent (REST API)
```
POST /api/v2/agent:run
```

| Aspect | Cortex Complete | Cortex Agent |
|--------|-----------------|--------------|
| Complexity | Low | High |
| Multi-step reasoning | No | Yes |
| Tool use | No | Yes |
| Latency | Lower | Higher |
| Setup | Just SQL | OAuth, REST API |

**Question for team**: Do we need multi-step reasoning, or is single-prompt sufficient?

---

### 3. Default LLM Provider

**Options**:
- **Ollama-first**: Privacy, works offline, requires local setup
- **Cortex-first**: Seamless, requires Snowflake connection
- **Auto-detect**: Try Cortex, fall back to Ollama

**Question for team**: What's the typical developer setup? Always connected to Snowflake?

---

## Security Review Items

### Must Fix Before Production

1. **SQL Injection in Cortex Calls**
   - Model name and prompts use string interpolation
   - Need parameterized queries
   ```typescript
   // Bad
   const sql = `SELECT CORTEX.COMPLETE('${model}', '${prompt}')`;

   // Good
   const sql = `SELECT CORTEX.COMPLETE(?, ?)`;
   await client.execute(sql, [model, prompt]);
   ```

2. **Input Validation**
   - Webview messages not validated before processing
   - Query IDs should be validated server-side too

3. **Logging Policy**
   - Query IDs are logged (could be considered sensitive)
   - Query text may be logged (definitely sensitive)
   - What's Honeywell's policy?

---

## UX Considerations

### Good UX Decisions
- Keyboard shortcuts for all major actions
- Real-time inline diagnostics (squiggly lines)
- Progress indicators during long operations

### UX Issues to Address
1. **Not cancellable** - Long operations can't be stopped
2. **Multiple dialogs** - 3 sequential dialogs after optimization
3. **No history** - Query IDs must be re-entered each time
4. **45-min latency warning** - Users need to understand this

---

## Missing Functionality (Prioritized)

### P0 - Must Have
- [ ] Fix URI errors in full extension
- [ ] Add `getCortexAgentConfig()` to ConfigManager
- [ ] Security fixes (SQL injection, input validation)

### P1 - Should Have
- [ ] Unit tests for new components
- [ ] Integration tests with Snowflake
- [ ] Operation cancellation support
- [ ] Query ID history/recent list

### P2 - Nice to Have
- [ ] Side-by-side diff view
- [ ] "Apply to file" action
- [ ] Batch optimization
- [ ] Telemetry/analytics

---

## Questions for the Team

### Technical
1. Do all teams have Snowflake **Enterprise Edition** (required for ACCESS_HISTORY)?
2. Is **45-minute latency** on ACCOUNT_USAGE acceptable?
3. What's the expected **Ollama adoption**? Should we make local LLM mandatory?

### Process
4. What's the **security review process** for VS Code extensions?
5. How do we handle **sensitive query content** in logs?
6. What's the **testing strategy** - unit, integration, E2E?

### Roadmap
7. Should we ship minimal version now, or wait for full version?
8. What's the timeline for production deployment?
9. Who are the pilot users for beta testing?

---

## Recommended Next Steps

1. **This Week**
   - Fix URI errors in full extension
   - Add missing ConfigManager method
   - Security fixes for SQL injection

2. **Next Sprint**
   - Add unit tests for new components
   - Pilot with 2-3 developers
   - Collect feedback

3. **Following Sprint**
   - Integration tests
   - UX improvements based on feedback
   - Production readiness review

---

## Appendix: File Changes Summary

### New Files Created
```
src/services/query-metadata-service.ts    (380 lines)
src/llm/providers/cortex-agent-provider.ts (440 lines)
src/commands/optimize-by-query-id.ts       (210 lines)
```

### Files Modified
```
src/llm/types.ts                 (+105 lines)
src/llm/llm-gateway.ts           (+75 lines)
src/ui/assistant-webview.ts      (+120 lines)
src/ui/types.ts                  (+1 line)
src/commands/index.ts            (+15 lines)
package.json                     (+35 lines)
```

### Total New Code
~1,400 lines of TypeScript
