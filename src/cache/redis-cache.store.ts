import { Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { CacheStore } from './cache.types';
import { ensureReady } from './redis.client';

export class RedisCacheStore implements CacheStore {
  readonly kind = 'redis' as const;
  private readonly logger = new Logger(RedisCacheStore.name);

  constructor(private readonly client: Redis) {}

  async get(key: string): Promise<string | null> {
    try {
      if (!(await ensureReady(this.client))) return this.down('get');
      return await this.client.get(key);
    } catch (error) {
      return this.down('get', error);
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    try {
      if (!(await ensureReady(this.client))) {
        this.down('set');
        return;
      }
      await this.client.set(key, value, 'EX', ttlSeconds);
    } catch (error) {
      this.down('set', error);
    }
  }

  async del(key: string): Promise<void> {
    try {
      if (!(await ensureReady(this.client))) {
        this.down('del');
        return;
      }
      await this.client.del(key);
    } catch (error) {
      this.down('del', error);
    }
  }

  async health(): Promise<'up' | 'down'> {
    try {
      if (!(await ensureReady(this.client))) return 'down';
      return (await this.client.ping()) === 'PONG' ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }

  private down(op: string, error?: unknown): null {
    this.logger.warn(
      `Cache ${op} skipped, Redis unavailable${error instanceof Error ? `: ${error.message}` : ''}`,
    );
    return null;
  }
}
