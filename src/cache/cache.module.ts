import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { CACHE_STORE, CacheStore, REDIS_CLIENT } from './cache.types';
import { MemoryCacheStore } from './memory-cache.store';
import { createRedisClient } from './redis.client';
import { RedisCacheStore } from './redis-cache.store';

/** Redis when REDIS_URL is set, otherwise an in-memory LRU behind the same interface. */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis | null => {
        const url = config.get<string>('REDIS_URL');
        return url ? createRedisClient(url) : null;
      },
    },
    {
      provide: CACHE_STORE,
      inject: [REDIS_CLIENT],
      useFactory: (client: Redis | null): CacheStore => {
        if (client) return new RedisCacheStore(client);
        new Logger('Cache').log('REDIS_URL not set, using in-memory cache.');
        return new MemoryCacheStore();
      },
    },
  ],
  exports: [REDIS_CLIENT, CACHE_STORE],
})
export class CacheModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: Redis | null) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.client && this.client.status !== 'end') {
      this.client.disconnect();
    }
  }
}
