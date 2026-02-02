# EDW Copilot v2.0 Quickstart Guide

Get up and running with EDW Copilot in 5 minutes.

## Prerequisites

- VS Code 1.85 or later
- Node.js 18+ (for development)
- Python 3.8+ with pip (for SQLFluff)
- Snowflake account access

## Installation

### 1. Install the Extension

```bash
# From VSIX file
code --install-extension edw-copilot-2.0.0.vsix

# Or from marketplace (when published)
code --install-extension honeywell-edw.edw-copilot
```

### 2. Install SQLFluff (Optional but Recommended)

```bash
pip install sqlfluff
```

### 3. Install Local Llama (Optional, for Restricted Data)

```bash
# Install Ollama
curl -fsSL https://ollama.ai/install.sh | sh

# Pull the CodeLlama model
ollama pull codellama:13b
```

## Configuration

### Quick Setup (VS Code Settings)

Open Settings (Ctrl+,) and search for "EDW Copilot":

```json
{
  "edwCopilot.snowflake.account": "your-account.us-east-1",
  "edwCopilot.snowflake.warehouse": "EDW_DEV_WH",
  "edwCopilot.snowflake.database": "EDW_DEV",
  "edwCopilot.snowflake.role": "EDW_DEVELOPER"
}
```

### Configure OAuth

1. Open Command Palette (Ctrl+Shift+P)
2. Run "EDW Copilot: Configure OAuth Secret"
3. Select "snowflake" and enter your client secret

### Configure Claude API (Optional)

1. Open Command Palette
2. Run "EDW Copilot: Set Claude API Key"
3. Enter your Anthropic API key

## First Use

### Connect to Snowflake

1. Open Command Palette (Ctrl+Shift+P)
2. Run "EDW Copilot: Connect to Snowflake"
3. Wait for connection confirmation

### Analyze Your First Query

1. Open any `.sql` file
2. Press `Ctrl+Shift+A` (or `Cmd+Shift+A` on Mac)
3. View recommendations in the EDW Copilot panel

### Optimize a Query

1. Open a SQL file
2. Right-click and select "EDW Copilot: Optimize SQL Query"
3. Or press `Ctrl+Shift+O`

## Key Features

### 🔍 SQL Analysis
- Automatic performance issue detection
- Honeywell standards compliance checking
- Security vulnerability scanning

### 🚀 Optimization
- AI-powered query optimization
- Join order suggestions
- Index recommendations
- Clustering key analysis

### 📝 Documentation
- Auto-generate SQL documentation
- Explain complex queries
- Generate data dictionaries

### 🛡️ Data Security
- Automatic PII detection
- Sensitivity-based routing (restricted data stays local)
- Data masking for external LLMs

## Keyboard Shortcuts

| Action | Windows/Linux | Mac |
|--------|---------------|-----|
| Analyze Query | Ctrl+Shift+A | Cmd+Shift+A |
| Optimize Query | Ctrl+Shift+O | Cmd+Shift+O |
| Format SQL | Ctrl+Shift+F | Cmd+Shift+F |
| Show Assistant | Ctrl+Shift+P | Cmd+Shift+P |

## Data Sensitivity Levels

EDW Copilot automatically routes requests based on data sensitivity:

| Level | Description | Allowed Providers |
|-------|-------------|-------------------|
| Public | No sensitive data | All providers |
| Internal | Internal emails, IPs | Cortex, Azure, Local |
| Confidential | Employee IDs, phone numbers | Cortex, Local only |
| Restricted | SSN, credit cards, API keys | Local Llama only |

## Troubleshooting

### "Connection failed" Error

1. Verify your Snowflake credentials
2. Check VPN/network connectivity
3. Ensure your role has required permissions

### "Local Llama not available"

1. Check Ollama is running: `ollama list`
2. Verify model is installed: `ollama pull codellama:13b`
3. Check endpoint in settings (default: `http://localhost:11434`)

### SQLFluff Issues

1. Verify installation: `sqlfluff --version`
2. Check dialect setting is "snowflake"
3. Review custom rules path in settings

## Getting Help

- **Documentation**: [EDW Wiki](https://wiki.honeywell.com/edw-copilot)
- **Support**: #edw-copilot-support on Teams
- **Issues**: [GitHub Issues](https://github.honeywell.com/EDW/edw-copilot/issues)

## Next Steps

1. Review the [Honeywell SQL Standards](./honeywell-standards/README.md)
2. Explore the [Architecture Documentation](./EDW_Copilot_Architecture_v2.html)
3. Join the #edw-copilot-users Teams channel
