import * as vscode from 'vscode';
import { ConnectionManager } from '../connection/connection-manager';
import { TokenManager } from '../auth/token-manager';
import { AzureOAuthProvider } from '../auth/azure-oauth';
import { SnowflakeConnectionConfig } from '../connection/types';
import { logger } from '../utils/logger';
import { ConfigManager } from '../utils/config';
import { ConnectOptions } from './types';

export class ConnectCommand {
  private connectionManager: ConnectionManager;
  private tokenManager: TokenManager;
  private oauthProvider: AzureOAuthProvider;
  private config: ConfigManager;

  constructor(
    connectionManager: ConnectionManager,
    tokenManager: TokenManager,
    oauthProvider: AzureOAuthProvider,
    config: ConfigManager
  ) {
    this.connectionManager = connectionManager;
    this.tokenManager = tokenManager;
    this.oauthProvider = oauthProvider;
    this.config = config;
  }

  async connect(options: ConnectOptions = {}): Promise<void> {
    // Check if already connected
    if (this.connectionManager.isConnected()) {
      const action = await vscode.window.showQuickPick(
        ['Keep current connection', 'Disconnect and reconnect'],
        { placeHolder: 'Already connected to Snowflake' }
      );

      if (action !== 'Disconnect and reconnect') {
        return;
      }

      await this.disconnect();
    }

    // Get connection method
    const method = await vscode.window.showQuickPick(
      [
        {
          label: '$(key) Azure AD SSO',
          description: 'Recommended - Use your corporate credentials',
          value: 'oauth',
        },
        {
          label: '$(person) Username & Password',
          description: 'Traditional authentication',
          value: 'password',
        },
        {
          label: '$(database) Saved Connection',
          description: 'Use a previously saved connection',
          value: 'saved',
        },
      ],
      { placeHolder: 'Select authentication method' }
    );

    if (!method) {
      return;
    }

    try {
      switch (method.value) {
        case 'oauth':
          await this.connectWithOAuth();
          break;
        case 'password':
          await this.connectWithPassword();
          break;
        case 'saved':
          await this.connectWithSavedProfile(options.profile);
          break;
      }
    } catch (error) {
      logger.error('Connection failed', error);
      void vscode.window.showErrorMessage(
        `Connection failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  async disconnect(): Promise<void> {
    if (!this.connectionManager.isConnected()) {
      void vscode.window.showInformationMessage('No active connection');
      return;
    }

    await this.connectionManager.disconnect();
    void vscode.window.showInformationMessage('Disconnected from Snowflake');
  }

  async showConnectionStatus(): Promise<void> {
    const isConnected = this.connectionManager.isConnected();

    if (!isConnected) {
      const action = await vscode.window.showInformationMessage(
        'Not connected to Snowflake',
        'Connect Now'
      );
      if (action === 'Connect Now') {
        await this.connect();
      }
      return;
    }

    const status = this.connectionManager.getStatus();
    const items: vscode.QuickPickItem[] = [
      {
        label: '$(check) Connected',
        description: `Account: ${status.account || 'Unknown'}`,
      },
      {
        label: '$(database) Database',
        description: status.database || 'Not selected',
      },
      {
        label: '$(symbol-namespace) Schema',
        description: status.schema || 'Not selected',
      },
      {
        label: '$(server) Warehouse',
        description: status.warehouse || 'Not selected',
      },
      {
        label: '$(person) User',
        description: status.user || 'Unknown',
      },
    ];

    const selected = await vscode.window.showQuickPick(items, {
      title: 'Snowflake Connection Status',
      placeHolder: 'Connection details',
    });

    if (selected?.label === '$(database) Database') {
      await this.selectDatabase();
    } else if (selected?.label === '$(symbol-namespace) Schema') {
      await this.selectSchema();
    } else if (selected?.label === '$(server) Warehouse') {
      await this.selectWarehouse();
    }
  }

  async selectDatabase(): Promise<void> {
    if (!this.connectionManager.isConnected()) {
      void vscode.window.showWarningMessage('Not connected to Snowflake');
      return;
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Loading databases...',
      },
      async () => {
        try {
          const databases = await this.connectionManager.getDatabases();
          const selected = await vscode.window.showQuickPick(databases, {
            placeHolder: 'Select database',
          });

          if (selected) {
            await this.connectionManager.useDatabase(selected);
            void vscode.window.showInformationMessage(`Using database: ${selected}`);
          }
        } catch (error) {
          logger.error('Failed to load databases', error);
          void vscode.window.showErrorMessage('Failed to load databases');
        }
      }
    );
  }

  async selectSchema(): Promise<void> {
    if (!this.connectionManager.isConnected()) {
      void vscode.window.showWarningMessage('Not connected to Snowflake');
      return;
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Loading schemas...',
      },
      async () => {
        try {
          const schemas = await this.connectionManager.getSchemas();
          const selected = await vscode.window.showQuickPick(schemas, {
            placeHolder: 'Select schema',
          });

          if (selected) {
            await this.connectionManager.useSchema(selected);
            void vscode.window.showInformationMessage(`Using schema: ${selected}`);
          }
        } catch (error) {
          logger.error('Failed to load schemas', error);
          void vscode.window.showErrorMessage('Failed to load schemas');
        }
      }
    );
  }

  async selectWarehouse(): Promise<void> {
    if (!this.connectionManager.isConnected()) {
      void vscode.window.showWarningMessage('Not connected to Snowflake');
      return;
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Loading warehouses...',
      },
      async () => {
        try {
          const warehouses = await this.connectionManager.getWarehouses();
          const selected = await vscode.window.showQuickPick(warehouses, {
            placeHolder: 'Select warehouse',
          });

          if (selected) {
            await this.connectionManager.useWarehouse(selected);
            void vscode.window.showInformationMessage(`Using warehouse: ${selected}`);
          }
        } catch (error) {
          logger.error('Failed to load warehouses', error);
          void vscode.window.showErrorMessage('Failed to load warehouses');
        }
      }
    );
  }

  private async connectWithOAuth(): Promise<void> {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Connecting with Azure AD...',
        cancellable: true,
      },
      async (progress, token) => {
        progress.report({ message: 'Starting OAuth flow...' });

        // Get account identifier
        const account = await this.promptForAccount();
        if (!account) {
          return;
        }

        progress.report({ message: 'Authenticating...' });

        // Start OAuth flow
        const authResult = await this.oauthProvider.authenticate(token);

        if (token.isCancellationRequested) {
          return;
        }

        progress.report({ message: 'Connecting to Snowflake...' });

        // Store token
        await this.tokenManager.storeToken(authResult.accessToken, authResult.expiresAt);

        // Build connection config
        const config: SnowflakeConnectionConfig = {
          account,
          authenticator: 'OAUTH',
          token: authResult.accessToken,
          warehouse: this.config.get('snowflake.warehouse', 'COMPUTE_WH'),
          database: this.config.get('snowflake.database'),
          schema: this.config.get('snowflake.schema'),
        };

        await this.connectionManager.connect(config);
        void vscode.window.showInformationMessage('Connected to Snowflake via Azure AD');
      }
    );
  }

  private async connectWithPassword(): Promise<void> {
    // Get connection details
    const account = await this.promptForAccount();
    if (!account) {
      return;
    }

    const username = await vscode.window.showInputBox({
      prompt: 'Snowflake username',
      placeHolder: 'your.username',
      ignoreFocusOut: true,
    });

    if (!username) {
      return;
    }

    const password = await vscode.window.showInputBox({
      prompt: 'Snowflake password',
      password: true,
      ignoreFocusOut: true,
    });

    if (!password) {
      return;
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Connecting to Snowflake...',
      },
      async () => {
        const config: SnowflakeConnectionConfig = {
          account,
          username,
          password,
          warehouse: this.config.get('snowflake.warehouse', 'COMPUTE_WH'),
          database: this.config.get('snowflake.database'),
          schema: this.config.get('snowflake.schema'),
        };

        await this.connectionManager.connect(config);

        // Ask if user wants to save connection
        const save = await vscode.window.showQuickPick(['Yes', 'No'], {
          placeHolder: 'Save this connection for future use?',
        });

        if (save === 'Yes') {
          await this.saveConnection(config, username);
        }

        void vscode.window.showInformationMessage('Connected to Snowflake');
      }
    );
  }

  private async connectWithSavedProfile(profileName?: string): Promise<void> {
    const profiles = this.getSavedProfiles();

    if (profiles.length === 0) {
      void vscode.window.showWarningMessage('No saved connections found');
      await this.connect();
      return;
    }

    let selectedProfile = profileName;

    if (!selectedProfile) {
      const selected = await vscode.window.showQuickPick(
        profiles.map(p => ({
          label: p.name,
          description: `${p.account} - ${p.username}`,
          profile: p,
        })),
        { placeHolder: 'Select saved connection' }
      );

      if (!selected) {
        return;
      }

      selectedProfile = selected.label;
    }

    const profile = profiles.find(p => p.name === selectedProfile);
    if (!profile) {
      void vscode.window.showErrorMessage(`Profile '${selectedProfile}' not found`);
      return;
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Connecting to ${profile.name}...`,
      },
      async () => {
        const password = await this.tokenManager.retrievePassword(profile.name);

        if (!password) {
          void vscode.window.showErrorMessage('Saved password not found. Please reconnect.');
          return;
        }

        const config: SnowflakeConnectionConfig = {
          account: profile.account,
          username: profile.username,
          password,
          warehouse: profile.warehouse,
          database: profile.database,
          schema: profile.schema,
        };

        await this.connectionManager.connect(config);
        void vscode.window.showInformationMessage(`Connected to ${profile.name}`);
      }
    );
  }

  private async promptForAccount(): Promise<string | undefined> {
    const defaultAccount = this.config.get<string>('snowflake.account');

    const account = await vscode.window.showInputBox({
      prompt: 'Snowflake account identifier',
      placeHolder: 'your-account.region.cloud',
      value: defaultAccount,
      ignoreFocusOut: true,
      validateInput: value => {
        if (!value) {
          return 'Account is required';
        }
        if (!/^[a-zA-Z0-9._-]+$/.test(value)) {
          return 'Invalid account format';
        }
        return null;
      },
    });

    return account;
  }

  private async saveConnection(
    config: SnowflakeConnectionConfig,
    username: string
  ): Promise<void> {
    const name = await vscode.window.showInputBox({
      prompt: 'Connection name',
      placeHolder: 'My Connection',
      validateInput: value => (value ? null : 'Name is required'),
    });

    if (!name) {
      return;
    }

    // Save profile to settings
    const profiles = this.getSavedProfiles();
    profiles.push({
      name,
      account: config.account,
      username,
      warehouse: config.warehouse,
      database: config.database,
      schema: config.schema,
    });

    await vscode.workspace
      .getConfiguration('edwCopilot')
      .update('savedConnections', profiles, vscode.ConfigurationTarget.Global);

    // Save password securely
    if (config.password) {
      await this.tokenManager.storePassword(name, config.password);
    }

    void vscode.window.showInformationMessage(`Connection '${name}' saved`);
  }

  private getSavedProfiles(): SavedProfile[] {
    return this.config.get<SavedProfile[]>('savedConnections', []);
  }
}

interface SavedProfile {
  name: string;
  account: string;
  username: string;
  warehouse?: string;
  database?: string;
  schema?: string;
}
