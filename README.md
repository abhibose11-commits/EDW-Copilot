# EDW Copilot

AI-powered SQL optimization, analysis, and development assistant for Honeywell Enterprise Data Warehouse on Snowflake.

## Features

### SQL Analysis & Optimization
- **Query Analysis** (`Ctrl+Shift+A`): Analyze SQL queries for performance issues, complexity, and best practices
- **Query Optimization** (`Ctrl+Shift+O`): Get AI-powered optimization suggestions
- **SQL Formatting** (`Ctrl+Shift+F`): Format SQL using SQLFluff with Snowflake dialect

### Honeywell Standards Compliance
- Real-time standards checking with inline diagnostics
- Rules include:
  - **HW001**: Table naming conventions (prefixes: dim_, fact_, stg_, raw_)
  - **HW002**: Column naming (snake_case enforcement)
  - **HW003**: Audit columns required (created_at, updated_at)
  - **HW004**: Transaction handling (explicit BEGIN/COMMIT)
  - **HW005**: Query documentation (comment requirements)

### AI Assistant
- Interactive chat panel for SQL questions
- Context-aware responses using your Snowflake schema
- Code generation and explanation capabilities

### Snowflake Integration
- Direct connection to Snowflake via OAuth or username/password
- Schema browsing and IntelliSense
- Query execution with result viewing

## Installation

1. Install the extension from VS Code Marketplace
2. Configure your Snowflake connection in settings
3. Open any `.sql` file to start using EDW Copilot

## Configuration

Open VS Code Settings and search for "EDW Copilot":

| Setting | Description | Default |
|---------|-------------|---------|
| `edwCopilot.snowflake.account` | Snowflake account identifier | - |
| `edwCopilot.snowflake.warehouse` | Default warehouse | EDW_DEV_WH |
| `edwCopilot.snowflake.database` | Default database | EDW_DEV |
| `edwCopilot.snowflake.schema` | Default schema | PUBLIC |
| `edwCopilot.snowflake.role` | Default role | EDW_DEVELOPER |
| `edwCopilot.localLlama.endpoint` | Ollama API endpoint | http://localhost:11434 |
| `edwCopilot.analysis.defaultSensitivity` | Data sensitivity level | internal |

## Commands

| Command | Shortcut | Description |
|---------|----------|-------------|
| Analyze Query | `Ctrl+Shift+A` | Analyze current SQL file |
| Optimize Query | `Ctrl+Shift+O` | Get optimization suggestions |
| Format SQL | `Ctrl+Shift+F` | Format with SQLFluff |
| Connect to Snowflake | - | Open connection dialog |
| Show AI Assistant | `Ctrl+Shift+P` | Open chat panel |
| Execute Query | `F5` | Run query against Snowflake |

## LLM Provider Routing

EDW Copilot automatically routes requests to appropriate LLM providers based on data sensitivity:

| Sensitivity Level | Allowed Providers |
|-------------------|-------------------|
| Public | Cortex, Claude, Ollama |
| Internal | Cortex, Ollama |
| Confidential | Cortex, Ollama |
| Restricted | Ollama only |

## Requirements

- VS Code 1.85.0 or higher
- Snowflake account with appropriate permissions
- Optional: SQLFluff for advanced formatting
- Optional: Ollama for local LLM support

## Getting Started

1. **Connect to Snowflake**: Click the database icon in the status bar or run "EDW Copilot: Connect to Snowflake"
2. **Open a SQL file**: The extension activates automatically for `.sql` files
3. **Analyze your query**: Press `Ctrl+Shift+A` to get analysis and recommendations
4. **Chat with the assistant**: Open the EDW Copilot panel in the sidebar

## Support

For issues and feature requests, please visit the [GitHub repository](https://github.honeywell.com/EDW/edw-copilot).

---

Built for Honeywell Data Engineers
