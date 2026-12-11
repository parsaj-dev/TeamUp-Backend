export const CACHE_STORE = Symbol('CACHE_STORE');
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

/**
 * Minimal key/value cache. Implementations never throw: a cache that is down
 * behaves like a cache that is empty, so callers always fall through to the
 * source of truth.
 */
export interface CacheStore {
  readonly kind: 'redis' | 'memory';
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** 'up' / 'down' for Redis; the memory store is always 'up'. */
  health(): Promise<'up' | 'down'>;
}
