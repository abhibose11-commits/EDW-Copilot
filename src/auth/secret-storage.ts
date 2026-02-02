import * as vscode from 'vscode';
import { ISecretStorage, AUTH_STORAGE_KEYS } from './types';
import { logger } from '../utils/logger';

export class SecretStorage implements ISecretStorage {
  private secrets: vscode.SecretStorage;

  constructor(secrets: vscode.SecretStorage) {
    this.secrets = secrets;
  }

  async get(key: string): Promise<string | undefined> {
    try {
      const value = await this.secrets.get(key);
      if (value) {
        logger.debug(`Retrieved secret for key: ${key}`);
      }
      return value;
    } catch (error) {
      logger.error(`Failed to get secret for key: ${key}`, error);
      return undefined;
    }
  }

  async set(key: string, value: string): Promise<void> {
    try {
      await this.secrets.store(key, value);
      logger.debug(`Stored secret for key: ${key}`);
    } catch (error) {
      logger.error(`Failed to store secret for key: ${key}`, error);
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.secrets.delete(key);
      logger.debug(`Deleted secret for key: ${key}`);
    } catch (error) {
      logger.error(`Failed to delete secret for key: ${key}`, error);
      throw error;
    }
  }

  async getAccessToken(): Promise<string | undefined> {
    return this.get(AUTH_STORAGE_KEYS.ACCESS_TOKEN);
  }

  async setAccessToken(token: string): Promise<void> {
    await this.set(AUTH_STORAGE_KEYS.ACCESS_TOKEN, token);
  }

  async getRefreshToken(): Promise<string | undefined> {
    return this.get(AUTH_STORAGE_KEYS.REFRESH_TOKEN);
  }

  async setRefreshToken(token: string): Promise<void> {
    await this.set(AUTH_STORAGE_KEYS.REFRESH_TOKEN, token);
  }

  async getClientSecret(): Promise<string | undefined> {
    return this.get(AUTH_STORAGE_KEYS.CLIENT_SECRET);
  }

  async setClientSecret(secret: string): Promise<void> {
    await this.set(AUTH_STORAGE_KEYS.CLIENT_SECRET, secret);
  }

  async getClaudeApiKey(): Promise<string | undefined> {
    return this.get(AUTH_STORAGE_KEYS.CLAUDE_API_KEY);
  }

  async setClaudeApiKey(key: string): Promise<void> {
    await this.set(AUTH_STORAGE_KEYS.CLAUDE_API_KEY, key);
  }

  async clearAll(): Promise<void> {
    const keys = Object.values(AUTH_STORAGE_KEYS);
    for (const key of keys) {
      await this.delete(key);
    }
    logger.info('All secrets cleared');
  }

  onDidChange(callback: (e: vscode.SecretStorageChangeEvent) => void): vscode.Disposable {
    return this.secrets.onDidChange(callback);
  }
}
