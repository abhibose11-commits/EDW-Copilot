import * as vscode from 'vscode';

export interface SnowflakeConfig {
  account: string;
  warehouse: string;
  database: string;
  schema: string;
  role: string;
}

export interface OAuthConfig {
  clientId: string;
  tokenEndpoint: string;
  scope: string;
}

export interface LocalLlamaConfig {
  endpoint: string;
  model: string;
}

export interface ChunkingConfig {
  maxLinesPerChunk: number;
  overlapLines: number;
}

export interface AnalysisConfig {
  autoDetectSensitivity: boolean;
  defaultSensitivity: 'public' | 'internal' | 'confidential' | 'restricted';
}

export interface FormattingConfig {
  enabled: boolean;
  dialect: string;
}

export interface StandardsConfig {
  enforceOnSave: boolean;
  showInlineWarnings: boolean;
}

export interface TelemetryConfig {
  enabled: boolean;
}

export interface EDWCopilotConfig {
  snowflake: SnowflakeConfig;
  oauth: OAuthConfig;
  localLlama: LocalLlamaConfig;
  chunking: ChunkingConfig;
  analysis: AnalysisConfig;
  formatting: FormattingConfig;
  standards: StandardsConfig;
  telemetry: TelemetryConfig;
}

export class ConfigManager {
  private static instance: ConfigManager;
  private readonly configSection = 'edwCopilot';

  static getInstance(): ConfigManager {
    if (!ConfigManager.instance) {
      ConfigManager.instance = new ConfigManager();
    }
    return ConfigManager.instance;
  }

  private getConfig(): vscode.WorkspaceConfiguration {
    return vscode.workspace.getConfiguration(this.configSection);
  }

  get<T>(key: string, defaultValue: T): T {
    return this.getConfig().get<T>(key, defaultValue);
  }

  async set<T>(key: string, value: T, global: boolean = true): Promise<void> {
    await this.getConfig().update(key, value, global);
  }

  getSnowflakeConfig(): SnowflakeConfig {
    const config = this.getConfig();
    return {
      account: config.get<string>('snowflake.account', ''),
      warehouse: config.get<string>('snowflake.warehouse', 'EDW_DEV_WH'),
      database: config.get<string>('snowflake.database', 'EDW_DEV'),
      schema: config.get<string>('snowflake.schema', 'PUBLIC'),
      role: config.get<string>('snowflake.role', 'EDW_DEVELOPER'),
    };
  }

  getOAuthConfig(): OAuthConfig {
    const config = this.getConfig();
    return {
      clientId: config.get<string>('auth.snowflake.oauthClientId', ''),
      tokenEndpoint: config.get<string>('auth.snowflake.oauthTokenEndpoint', ''),
      scope: config.get<string>('auth.snowflake.oauthScope', ''),
    };
  }

  getLocalLlamaConfig(): LocalLlamaConfig {
    const config = this.getConfig();
    return {
      endpoint: config.get<string>('localLlama.endpoint', 'http://localhost:11434'),
      model: config.get<string>('localLlama.model', 'codellama:13b'),
    };
  }

  getChunkingConfig(): ChunkingConfig {
    const config = this.getConfig();
    return {
      maxLinesPerChunk: config.get<number>('chunking.maxLinesPerChunk', 2000),
      overlapLines: config.get<number>('chunking.overlapLines', 100),
    };
  }

  getAnalysisConfig(): AnalysisConfig {
    const config = this.getConfig();
    return {
      autoDetectSensitivity: config.get<boolean>('analysis.autoDetectSensitivity', true),
      defaultSensitivity: config.get<'public' | 'internal' | 'confidential' | 'restricted'>(
        'analysis.defaultSensitivity',
        'internal'
      ),
    };
  }

  getFormattingConfig(): FormattingConfig {
    const config = this.getConfig();
    return {
      enabled: config.get<boolean>('formatting.enabled', true),
      dialect: config.get<string>('formatting.dialect', 'snowflake'),
    };
  }

  getStandardsConfig(): StandardsConfig {
    const config = this.getConfig();
    return {
      enforceOnSave: config.get<boolean>('standards.enforceOnSave', false),
      showInlineWarnings: config.get<boolean>('standards.showInlineWarnings', true),
    };
  }

  getTelemetryConfig(): TelemetryConfig {
    const config = this.getConfig();
    return {
      enabled: config.get<boolean>('telemetry.enabled', true),
    };
  }

  getFullConfig(): EDWCopilotConfig {
    return {
      snowflake: this.getSnowflakeConfig(),
      oauth: this.getOAuthConfig(),
      localLlama: this.getLocalLlamaConfig(),
      chunking: this.getChunkingConfig(),
      analysis: this.getAnalysisConfig(),
      formatting: this.getFormattingConfig(),
      standards: this.getStandardsConfig(),
      telemetry: this.getTelemetryConfig(),
    };
  }

  onConfigChange(callback: (e: vscode.ConfigurationChangeEvent) => void): vscode.Disposable {
    return vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration(this.configSection)) {
        callback(e);
      }
    });
  }
}

export const configManager = ConfigManager.getInstance();
