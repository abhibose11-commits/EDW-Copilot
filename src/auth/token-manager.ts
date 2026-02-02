import * as vscode from 'vscode';
import { ITokenManager, TokenInfo, OAuthConfig, AUTH_STORAGE_KEYS } from './types';
import { SecretStorage } from './secret-storage';
import { logger } from '../utils/logger';
import { AuthenticationError } from '../utils/error-handler';

const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000; // 5 minutes before expiry

export class TokenManager implements ITokenManager {
  private secretStorage: SecretStorage;
  private oauthConfig: OAuthConfig;
  private tokenInfo?: TokenInfo;
  private refreshPromise?: Promise<TokenInfo>;
  private globalState: vscode.Memento;

  constructor(
    secretStorage: SecretStorage,
    oauthConfig: OAuthConfig,
    globalState: vscode.Memento
  ) {
    this.secretStorage = secretStorage;
    this.oauthConfig = oauthConfig;
    this.globalState = globalState;
  }

  async initialize(): Promise<void> {
    try {
      const accessToken = await this.secretStorage.getAccessToken();
      const refreshToken = await this.secretStorage.getRefreshToken();
      const expiresAt = this.globalState.get<number>(AUTH_STORAGE_KEYS.TOKEN_EXPIRY);

      if (accessToken && expiresAt) {
        this.tokenInfo = {
          accessToken,
          refreshToken,
          expiresAt,
          tokenType: 'Bearer',
          scope: this.oauthConfig.scope,
        };
        logger.info('Token info loaded from storage');
      }
    } catch (error) {
      logger.error('Failed to initialize token manager', error);
    }
  }

  async getValidToken(): Promise<string> {
    if (!this.tokenInfo) {
      throw new AuthenticationError('No token available. Please authenticate first.');
    }

    if (this.isTokenExpired() || this.shouldRefreshToken()) {
      await this.refreshToken();
    }

    return this.tokenInfo.accessToken;
  }

  isTokenExpired(): boolean {
    if (!this.tokenInfo) {
      return true;
    }
    return Date.now() >= this.tokenInfo.expiresAt;
  }

  private shouldRefreshToken(): boolean {
    if (!this.tokenInfo) {
      return false;
    }
    return Date.now() >= this.tokenInfo.expiresAt - TOKEN_REFRESH_BUFFER_MS;
  }

  async refreshToken(): Promise<TokenInfo> {
    // Prevent concurrent refresh attempts
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = this.doRefreshToken();
    try {
      const result = await this.refreshPromise;
      return result;
    } finally {
      this.refreshPromise = undefined;
    }
  }

  private async doRefreshToken(): Promise<TokenInfo> {
    if (!this.tokenInfo?.refreshToken) {
      throw new AuthenticationError('No refresh token available. Please re-authenticate.');
    }

    const clientSecret = await this.secretStorage.getClientSecret();
    if (!clientSecret) {
      throw new AuthenticationError('Client secret not configured.');
    }

    try {
      logger.info('Refreshing access token...');

      const params = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: this.tokenInfo.refreshToken,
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
        throw new AuthenticationError(`Token refresh failed: ${response.status} ${errorText}`);
      }

      const data = await response.json() as {
        access_token: string;
        refresh_token?: string;
        expires_in: number;
        token_type: string;
        scope?: string;
      };

      const newTokenInfo: TokenInfo = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || this.tokenInfo.refreshToken,
        expiresAt: Date.now() + data.expires_in * 1000,
        tokenType: data.token_type,
        scope: data.scope || this.oauthConfig.scope,
      };

      await this.saveTokenInfo(newTokenInfo);
      logger.info('Token refreshed successfully');

      return newTokenInfo;
    } catch (error) {
      logger.error('Token refresh failed', error);
      throw error instanceof AuthenticationError
        ? error
        : new AuthenticationError('Token refresh failed', error as Error);
    }
  }

  async setTokenInfo(tokenInfo: TokenInfo): Promise<void> {
    await this.saveTokenInfo(tokenInfo);
  }

  private async saveTokenInfo(tokenInfo: TokenInfo): Promise<void> {
    this.tokenInfo = tokenInfo;
    await this.secretStorage.setAccessToken(tokenInfo.accessToken);
    if (tokenInfo.refreshToken) {
      await this.secretStorage.setRefreshToken(tokenInfo.refreshToken);
    }
    await this.globalState.update(AUTH_STORAGE_KEYS.TOKEN_EXPIRY, tokenInfo.expiresAt);
  }

  async clearTokens(): Promise<void> {
    this.tokenInfo = undefined;
    await this.secretStorage.delete(AUTH_STORAGE_KEYS.ACCESS_TOKEN);
    await this.secretStorage.delete(AUTH_STORAGE_KEYS.REFRESH_TOKEN);
    await this.globalState.update(AUTH_STORAGE_KEYS.TOKEN_EXPIRY, undefined);
    logger.info('Tokens cleared');
  }

  getTokenInfo(): TokenInfo | undefined {
    return this.tokenInfo;
  }

  hasValidToken(): boolean {
    return this.tokenInfo !== undefined && !this.isTokenExpired();
  }

  getTimeUntilExpiry(): number {
    if (!this.tokenInfo) {
      return 0;
    }
    return Math.max(0, this.tokenInfo.expiresAt - Date.now());
  }
}
