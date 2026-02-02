# EDW Copilot v2.0 Strategy Document

## Executive Summary

EDW Copilot v2.0 is an AI-powered VS Code extension designed to enhance productivity for Honeywell's 200+ data engineers working with the Enterprise Data Warehouse (EDW) on Snowflake. The tool provides intelligent SQL optimization, automated standards enforcement, and context-aware assistance while maintaining strict data security through tiered LLM routing.

**Key Value Propositions:**
- 40% reduction in SQL development time through AI-assisted optimization
- 60% fewer standards violations through automated checking
- Zero data exposure risk via intelligent routing (restricted data never leaves on-prem)
- Seamless integration with existing Snowflake and Azure infrastructure

## Problem Statement

### Current Challenges

1. **Performance Issues**: Large SQL files (2,000-10,000+ lines) are difficult to optimize manually
2. **Standards Compliance**: Manual enforcement of Honeywell naming conventions is error-prone
3. **Knowledge Silos**: Tribal knowledge about SAP-to-Snowflake mappings isn't documented
4. **Security Concerns**: Data engineers need AI assistance but can't send PII to external services
5. **Tool Fragmentation**: Multiple disconnected tools for linting, formatting, and analysis

### Business Impact
- 3-4 hours/week per engineer spent on manual code reviews
- 20% of production incidents related to SQL performance issues
- Compliance audit findings related to naming convention violations

## Solution Architecture

### Core Components

```
┌─────────────────────────────────────────────────────────────────┐
│                     VS Code Extension                           │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐             │
│  │   SQL       │  │  Standards  │  │  Assistant  │             │
│  │   Editor    │  │   Checker   │  │   Panel     │             │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘             │
│         │                │                │                     │
│         └────────────────┼────────────────┘                     │
│                          ▼                                      │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │                    LLM Gateway                            │  │
│  │  ┌─────────────┐ ┌─────────────┐ ┌─────────────────────┐  │  │
│  │  │ Data        │ │ Router      │ │ Quota Manager       │  │  │
│  │  │ Sanitizer   │ │             │ │                     │  │  │
│  │  └─────────────┘ └─────────────┘ └─────────────────────┘  │  │
│  └──────────────────────────────────────────────────────────┘  │
│                          │                                      │
└──────────────────────────┼──────────────────────────────────────┘
                           ▼
    ┌──────────────────────────────────────────────────────────┐
    │              LLM Provider Selection                       │
    ├──────────────┬──────────────┬──────────────┬─────────────┤
    │  Snowflake   │  Local       │  Claude      │  Azure      │
    │  Cortex      │  Llama       │  API         │  OpenAI     │
    │  (Default)   │  (Restricted)│  (Complex)   │  (Fallback) │
    └──────────────┴──────────────┴──────────────┴─────────────┘
```

### Data Flow

1. **Input**: User SQL code in VS Code editor
2. **Analysis**: 
   - Automatic PII detection
   - Sensitivity classification
   - Chunking for large files (>2,000 lines)
3. **Routing**: Based on sensitivity level
   - Public/Internal → Snowflake Cortex (preferred)
   - Confidential → Cortex or Local Llama
   - Restricted → Local Llama only
4. **Processing**: LLM analysis with context
5. **Output**: Recommendations, optimized code, documentation

## Features

### Phase 1 (MVP) - Current Release

| Feature | Description | Status |
|---------|-------------|--------|
| SQL Analysis | Basic performance recommendations | ✅ Complete |
| Standards Checking | Honeywell naming conventions | ✅ Complete |
| Cortex Integration | Primary LLM provider | ✅ Complete |
| OAuth Authentication | Azure AD integration | ✅ Complete |
| Local Llama Support | For restricted data | ✅ Complete |
| SQLFluff Integration | Formatting & linting | ✅ Complete |

### Phase 2 (Q2 2026)

| Feature | Description | Target |
|---------|-------------|--------|
| Large File Chunking | Handle 10K+ line files | April |
| Cortex Agent | Query history analysis | April |
| VS Code Webview | Enhanced UI panels | May |
| Test Coverage | 80%+ unit test coverage | May |
| CI/CD Pipeline | Automated build & deploy | June |

### Phase 3 (Q3 2026)

| Feature | Description | Target |
|---------|-------------|--------|
| SAP Mapping Assistant | Automated ABAP translation | July |
| Team Analytics | Usage dashboards | August |
| Custom Rule Builder | UI for custom SQLFluff rules | September |
| GitHub Integration | PR review automation | September |

## Technical Specifications

### Authentication

```typescript
// Azure AD OAuth for Snowflake
{
  authenticator: 'OAUTH',
  token: azureADToken,
  tokenEndpoint: 'https://login.microsoftonline.com/{tenantId}/oauth2/v2.0/token'
}
```

### Data Sensitivity Detection

| Pattern | Classification | Action |
|---------|---------------|--------|
| SSN (XXX-XX-XXXX) | Restricted | Local only, mask in logs |
| Credit Card | Restricted | Local only, mask in logs |
| API Keys | Restricted | Local only, mask in logs |
| Employee ID (XX######) | Confidential | Cortex or Local |
| Email addresses | Internal | Cortex preferred |
| General SQL | Public | Any provider |

### Performance Targets

| Metric | Target | Current |
|--------|--------|---------|
| Analysis latency (<500 lines) | <3s | 2.1s |
| Analysis latency (>2K lines) | <15s | TBD |
| SQLFluff lint | <1s | 0.8s |
| Token refresh | <500ms | 320ms |

## Security Considerations

### Data Protection
- **At Rest**: All cached responses encrypted using VS Code SecretStorage
- **In Transit**: TLS 1.3 for all external communications
- **PII Handling**: Automatic detection and masking before external API calls

### Access Control
- Role-based warehouse access via Snowflake RBAC
- OAuth tokens scoped to minimum required permissions
- Audit logging for all LLM queries

### Compliance
- SOC 2 Type II compatible architecture
- GDPR data minimization principles
- Honeywell InfoSec approved design

## Success Metrics

### Quantitative KPIs

| Metric | Baseline | Target (6mo) |
|--------|----------|--------------|
| SQL analysis time | 15 min/query | 3 min/query |
| Standards violations per PR | 8.2 | 2.0 |
| Query performance issues | 12/month | 4/month |
| Developer satisfaction | N/A | 4.2/5 |

### Qualitative Goals
- Positive feedback from VP-level stakeholders
- Adoption by 80% of EDW team within 6 months
- Featured in Honeywell technology newsletter

## Risk Assessment

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|------------|
| Cortex availability | Low | High | Local Llama fallback |
| False positive recommendations | Medium | Medium | User approval workflow |
| OAuth token expiration | Medium | Low | Auto-refresh mechanism |
| Large file performance | Medium | High | Chunking with progress |

## Resource Requirements

### Team
- Lead Developer: 1 FTE
- QA Engineer: 0.5 FTE  
- DevOps Support: 0.25 FTE

### Infrastructure
- Local Llama server (existing VM)
- Snowflake Cortex (existing capacity)
- Azure AD application registration

### Budget
- Claude API: ~$200/month (complex queries only)
- Infrastructure: $0 (using existing)
- Total annual: ~$2,400

## Timeline

```
Jan 2026    │ Feb         │ Mar         │ Apr         │ May         │ Jun
────────────┼─────────────┼─────────────┼─────────────┼─────────────┼────────────
Phase 1     │             │             │ Phase 2                   │
MVP         │ Beta        │ GA          │ Large Files │ Testing     │ CI/CD
Complete    │ Testing     │ Release     │ & Cortex    │ Coverage    │ Pipeline
────────────┴─────────────┴─────────────┴─────────────┴─────────────┴────────────
```

## Appendix

### A. Glossary
- **Cortex**: Snowflake's built-in LLM service
- **EDW**: Enterprise Data Warehouse
- **LLM**: Large Language Model
- **PII**: Personally Identifiable Information
- **SQLFluff**: Open-source SQL linter

### B. Related Documents
- [Architecture Diagram](./EDW_Copilot_Architecture_v2.html)
- [Testing Strategy](./TESTING_STRATEGY.md)
- [Honeywell Standards](./honeywell-standards/README.md)
- [Quickstart Guide](./QUICKSTART.md)

### C. Contact
- Product Owner: Abhi (EDW Team Lead)
- Technical Questions: #edw-copilot-support
- Feature Requests: GitHub Issues
