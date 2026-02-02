import * as vscode from 'vscode';
import { OAuthConfig, TokenInfo, AuthenticationResult, AuthState } from './types';
import { SecretStorage } from './secret-storage';
import { TokenManager } from './token-manager';
import { logger } from '../utils/logger';
import { configManager } from '../utils/config';
import { AuthenticationError } from '../utils/error-handler';

export class AzureOAuthProvider {
  private secretStorage: SecretStorage;
  private tokenManager: TokenManager;
  private oauthConfig: OAuthConfig;
  private authState: AuthState = { isAuthenticated: false };

  constructor(context: vscode.ExtensionContext) {
    this.secretStorage = new SecretStorage(context.secrets);
    this.oauthConfig = this.buildOAuthConfig();
    this.tokenManager = new TokenManager(
      this.secretStorage,
      this.oauthConfig,
      context.globalState
    );
  }

  private buildOAuthConfig(): OAuthConfig {
    const config = configManager.getOAuthConfig();
    return {
      clientId: config.clientId,
      tokenEndpoint: config.tokenEndpoint,
      scope: config.scope,
    };
  }

  async initialize(): Promise<void> {
    await this.tokenManager.initialize();
    this.authState.isAuthenticated = this.tokenManager.hasValidToken();
    if (this.authState.isAuthenticated) {
      this.authState.tokenInfo = this.tokenManager.getTokenInfo();
      logger.info('OAuth provider initialized with existing token');
    } else {
      logger.info('OAuth provider initialized without token');
    }
  }

  async authenticate(): Promise<AuthenticationResult> {
    try {
      // Check if we have a valid token
      if (this.tokenManager.hasValidToken()) {
        return {
          success: true,
          token: this.tokenManager.getTokenInfo(),
        };
      }

      // Try to refresh existing token
      const tokenInfo = this.tokenManager.getTokenInfo();
      if (tokenInfo?.refreshToken) {
        try {
          const refreshedToken = await this.tokenManager.refreshToken();
          this.authState = { isAuthenticated: true, tokenInfo: refreshedToken };
          return { success: true, token: refreshedToken };
        } catch {
          logger.warn('Token refresh failed, need to re-authenticate');
        }
      }

      // Need to perform interactive authentication
      const token = await this.performInteractiveAuth();
      await this.tokenManager.setTokenInfo(token);
      this.authState = { isAuthenticated: true, tokenInfo: token };
      return { success: true, token };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Authentication failed';
      this.authState = { isAuthenticated: false, error: message };
      return { success: false, error: message };
    }
  }

  private async performInteractiveAuth(): Promise<TokenInfo> {
    // For OAuth with Azure AD, we'll use a simplified flow
    // In a real implementation, you would use PKCE flow with browser redirect

    const clientSecret = await this.secretStorage.getClientSecret();
    if (!clientSecret) {
      throw new AuthenticationError(
        'Client secret not configured. Run "EDW Copilot: Configure OAuth Secret" first.'
      );
    }

    if (!this.oauthConfig.clientId || !this.oauthConfig.tokenEndpoint) {
      throw new AuthenticationError(
        'OAuth not configured. Please set clientId and tokenEndpoint in settings.'
      );
    }

    // For Snowflake OAuth with Azure AD, we typically use client credentials flow
    // or resource owner password flow depending on the setup
    const params = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.oauthConfig.clientId,
      client_secret: clientSecret,
      scope: this.oauthConfig.scope,
    });

    const response = await fetch(this.oauthConfig.tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new AuthenticationError(`Authentication failed: ${response.status} ${errorText}`);
    }

    const data = await response.json() as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      token_type: string;
      scope?: string;
    };

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + data.expires_in * 1000,
      tokenType: data.token_type,
      scope: data.scope || this.oauthConfig.scope,
    };
  }

  async getAccessToken(): Promise<string> {
    return this.tokenManager.getValidToken();
  }

  async logout(): Promise<void> {
    await this.tokenManager.clearTokens();
    this.authState = { isAuthenticated: false };
    logger.info('User logged out');
  }

  getAuthState(): AuthState {
    return { ...this.authState };
  }

  isAuthenticated(): boolean {
    return this.authState.isAuthenticated;
  }

  getSecretStorage(): SecretStorage {
    return this.secretStorage;
  }

  getTokenManager(): TokenManager {
    return this.tokenManager;
  }
}

// Command registration for auth-related commands
export function registerAuthCommands(
  context: vscode.ExtensionContext,
  authProvider: AzureOAuthProvider
): void {
  // Set Client Secret command
  context.subscriptions.push(
    vscode.commands.registerCommand('edwCopilot.setClientSecret', async () => {
      const secret = await vscode.window.showInputBox({
        prompt: 'Enter OAuth Client Secret',
        password: true,
        placeHolder: 'Your Azure AD client secret',
        ignoreFocusOut: true,
      });

      if (secret) {
        await authProvider.getSecretStorage().setClientSecret(secret);
        void vscode.window.showInformationMessage('OAuth client secret saved securely.');
      }
    })
  );

  // Set Claude API Key command
  context.subscriptions.push(
    vscode.commands.registerCommand('edwCopilot.setClaudeApiKey', async () => {
      const apiKey = await vscode.window.showInputBox({
        prompt: 'Enter Claude API Key',
        password: true,
        placeHolder: 'sk-ant-...',
        ignoreFocusOut: true,
      });

      if (apiKey) {
        await authProvider.getSecretStorage().setClaudeApiKey(apiKey);
        void vscode.window.showInformationMessage('Claude API key saved securely.');
      }
    })
  );
}
