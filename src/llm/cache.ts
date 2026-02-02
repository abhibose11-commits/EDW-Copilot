import * as crypto from 'crypto';
import { LLMResponse, CacheEntry, CacheConfig, LLMRequest } from './types';
import { logger } from '../utils/logger';

const DEFAULT_CACHE_CONFIG: CacheConfig = {
  maxSize: 100,
  ttlMs: 60 * 60 * 1000, // 1 hour
  enabled: true,
};

export class ResponseCache {
  private cache: Map<string, CacheEntry> = new Map();
  private config: CacheConfig;

  constructor(config?: Partial<CacheConfig>) {
    this.config = { ...DEFAULT_CACHE_CONFIG, ...config };
  }

  generateKey(request: LLMRequest): string {
    const keyData = {
      task: request.task,
      input: request.input,
      sensitivity: request.sensitivity,
      context: request.context,
    };

    const hash = crypto
      .createHash('sha256')
      .update(JSON.stringify(keyData))
      .digest('hex')
      .substring(0, 16);

    return `cache-${request.task}-${hash}`;
  }

  get(request: LLMRequest): LLMResponse | null {
    if (!this.config.enabled) {
      return null;
    }

    const key = this.generateKey(request);
    const entry = this.cache.get(key);

    if (!entry) {
      return null;
    }

    // Check if expired
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      logger.debug(`Cache entry expired: ${key}`);
      return null;
    }

    // Update hit count
    entry.hitCount++;

    logger.debug(`Cache hit: ${key} (hits: ${entry.hitCount})`);
    return { ...entry.response, cached: true };
  }

  set(request: LLMRequest, response: LLMResponse): void {
    if (!this.config.enabled) {
      return;
    }

    // Don't cache error responses
    if (response.output.startsWith('Error:')) {
      return;
    }

    const key = this.generateKey(request);

    // Evict oldest entries if cache is full
    if (this.cache.size >= this.config.maxSize) {
      this.evictOldest();
    }

    const entry: CacheEntry = {
      response,
      timestamp: Date.now(),
      expiresAt: Date.now() + this.config.ttlMs,
      hitCount: 0,
    };

    this.cache.set(key, entry);
    logger.debug(`Cached response: ${key}`);
  }

  private evictOldest(): void {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;

    for (const [key, entry] of this.cache.entries()) {
      if (entry.timestamp < oldestTime) {
        oldestTime = entry.timestamp;
        oldestKey = key;
      }
    }

    if (oldestKey) {
      this.cache.delete(oldestKey);
      logger.debug(`Evicted oldest cache entry: ${oldestKey}`);
    }
  }

  clear(): void {
    const size = this.cache.size;
    this.cache.clear();
    logger.info(`Cleared ${size} cache entries`);
  }

  getStats(): {
    size: number;
    maxSize: number;
    hitRate: number;
    oldestEntry: Date | null;
  } {
    let totalHits = 0;
    let oldestTime = Infinity;

    for (const entry of this.cache.values()) {
      totalHits += entry.hitCount;
      if (entry.timestamp < oldestTime) {
        oldestTime = entry.timestamp;
      }
    }

    return {
      size: this.cache.size,
      maxSize: this.config.maxSize,
      hitRate: this.cache.size > 0 ? totalHits / this.cache.size : 0,
      oldestEntry: oldestTime < Infinity ? new Date(oldestTime) : null,
    };
  }

  setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
    if (!enabled) {
      this.clear();
    }
  }

  setTTL(ttlMs: number): void {
    this.config.ttlMs = ttlMs;
  }

  prune(): number {
    const now = Date.now();
    let pruned = 0;

    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
        pruned++;
      }
    }

    if (pruned > 0) {
      logger.debug(`Pruned ${pruned} expired cache entries`);
    }

    return pruned;
  }
}
