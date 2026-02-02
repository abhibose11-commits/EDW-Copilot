export interface OAuthConfig {
  clientId: string;
  clientSecret?: string;
  tokenEndpoint: string;
  authorizationEndpoint?: string;
  scope: string;
  redirectUri?: string;
}

export interface TokenInfo {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  tokenType: string;
  scope: string;
}

export interface AuthState {
  isAuthenticated: boolean;
  tokenInfo?: TokenInfo;
  error?: string;
  lastRefresh?: Date;
}

export interface ITokenManager {
  getValidToken(): Promise<string>;
  refreshToken(): Promise<TokenInfo>;
  clearTokens(): Promise<void>;
  isTokenExpired(): boolean;
  getTokenInfo(): TokenInfo | undefined;
}

export interface ISecretStorage {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface AuthCredentials {
  username?: string;
  password?: string;
  oauthToken?: string;
  privateKey?: string;
  privateKeyPath?: string;
  privateKeyPass?: string;
}

export type AuthenticatorType = 'SNOWFLAKE' | 'OAUTH' | 'EXTERNALBROWSER' | 'SNOWFLAKE_JWT';

export interface AuthenticationResult {
  success: boolean;
  token?: TokenInfo;
  error?: string;
}

export const AUTH_STORAGE_KEYS = {
  ACCESS_TOKEN: 'edwCopilot.auth.accessToken',
  REFRESH_TOKEN: 'edwCopilot.auth.refreshToken',
  TOKEN_EXPIRY: 'edwCopilot.auth.tokenExpiry',
  CLIENT_SECRET: 'edwCopilot.auth.clientSecret',
  CLAUDE_API_KEY: 'edwCopilot.auth.claudeApiKey',
} as const;
