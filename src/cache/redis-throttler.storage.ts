import { Logger } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import type Redis from 'ioredis';
import { ensureReady } from './redis.client';

/**
 * Fixed-window rate limit counters in Redis, shared by every instance.
 * If Redis is unreachable it falls back to per-process counters, so a Redis
 * outage weakens the limit instead of failing requests.
 */
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly fallback = new ThrottlerStorageService();

  constructor(private readonly client: Redis) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const redisKey = `throttle:${throttlerName}:${key}`;
    try {
      if (!(await ensureReady(this.client))) throw new Error('not ready');
      const results = await this.client
        .multi()
        .incr(redisKey)
        .pttl(redisKey)
        .exec();
      const hits = Number(results?.[0]?.[1]);
      let remainingMs = Number(results?.[1]?.[1]);
      if (!Number.isFinite(hits)) throw new Error('bad reply');
      if (!(remainingMs > 0)) {
        await this.client.pexpire(redisKey, ttl);
        remainingMs = ttl;
      }
      const isBlocked = hits > limit;
      const seconds = Math.ceil(remainingMs / 1000);
      return {
        totalHits: hits,
        timeToExpire: seconds,
        isBlocked,
        timeToBlockExpire: isBlocked ? seconds : 0,
      };
    } catch (error) {
      this.logger.warn(
        `Redis throttling unavailable, using local counters: ${(error as Error).message}`,
      );
      return this.fallback.increment(
        key,
        ttl,
        limit,
        blockDuration,
        throttlerName,
      );
    }
  }
}
