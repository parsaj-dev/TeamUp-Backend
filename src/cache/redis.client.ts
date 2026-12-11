import { Logger } from '@nestjs/common';
import Redis from 'ioredis';

const logger = new Logger('Redis');

/**
 * Builds a client that fails fast: it connects lazily, never queues commands
 * while disconnected, and gives up on a command after ~1.5 s. Works with
 * rediss:// URLs (TLS), e.g. Upstash.
 */
export function createRedisClient(url: string): Redis {
  const client = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 2_000,
    commandTimeout: 1_500,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });
  let lastLogged = 0;
  client.on('error', (error: Error) => {
    // ioredis emits on every failed reconnect; log at most once a minute.
    if (Date.now() - lastLogged > 60_000) {
      lastLogged = Date.now();
      logger.warn(`Redis error: ${error.message}`);
    }
  });
  return client;
}

/** True when the client is (or could just be made) ready to take commands. */
export async function ensureReady(client: Redis): Promise<boolean> {
  if (client.status === 'ready') return true;
  if (client.status === 'wait' || client.status === 'end') {
    try {
      await client.connect();
    } catch {
      return false;
    }
  }
  return (client.status as string) === 'ready';
}
