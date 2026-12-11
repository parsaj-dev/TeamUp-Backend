import { RedisCacheStore } from './redis-cache.store';
import { RedisThrottlerStorage } from './redis-throttler.storage';

function client(overrides: Record<string, unknown> = {}) {
  return {
    status: 'ready',
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn().mockResolvedValue('v'),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    ping: jest.fn().mockResolvedValue('PONG'),
    ...overrides,
  };
}

describe('RedisCacheStore (client mocked)', () => {
  it('delegates to Redis with an expiry', async () => {
    const c = client();
    const store = new RedisCacheStore(c as never);
    expect(await store.get('k')).toBe('v');
    await store.set('k', 'x', 30);
    expect(c.set).toHaveBeenCalledWith('k', 'x', 'EX', 30);
    await store.del('k');
    expect(c.del).toHaveBeenCalledWith('k');
    expect(await store.health()).toBe('up');
  });

  it('behaves like an empty cache when commands fail', async () => {
    const boom = jest.fn().mockRejectedValue(new Error('ETIMEDOUT'));
    const store = new RedisCacheStore(
      client({ get: boom, set: boom, del: boom, ping: boom }) as never,
    );
    expect(await store.get('k')).toBeNull();
    await expect(store.set('k', 'x', 1)).resolves.toBeUndefined();
    await expect(store.del('k')).resolves.toBeUndefined();
    expect(await store.health()).toBe('down');
  });

  it('behaves like an empty cache when it cannot connect', async () => {
    const c = client({
      status: 'wait',
      connect: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    });
    const store = new RedisCacheStore(c as never);
    expect(await store.get('k')).toBeNull();
    await store.set('k', 'x', 1);
    await store.del('k');
    expect(c.get).not.toHaveBeenCalled();
    expect(await store.health()).toBe('down');
  });

  it('connects lazily on first use', async () => {
    const c = client({ status: 'wait' });
    c.connect.mockImplementation(() => {
      c.status = 'ready';
      return Promise.resolve();
    });
    await new RedisCacheStore(c as never).get('k');
    expect(c.connect).toHaveBeenCalledTimes(1);
  });
});

describe('RedisThrottlerStorage (client mocked)', () => {
  function throttleClient(hits: number, pttl: number) {
    const exec = jest.fn().mockResolvedValue([
      [null, hits],
      [null, pttl],
    ]);
    const multi = {
      incr: jest.fn().mockReturnThis(),
      pttl: jest.fn().mockReturnThis(),
      exec,
    };
    return {
      status: 'ready',
      multi: jest.fn(() => multi),
      pexpire: jest.fn().mockResolvedValue(1),
    };
  }

  it('counts hits and blocks above the limit', async () => {
    const storage = new RedisThrottlerStorage(
      throttleClient(3, 30_000) as never,
    );
    expect(await storage.increment('ip', 60_000, 5, 0, 'default')).toEqual({
      totalHits: 3,
      timeToExpire: 30,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    const blocked = new RedisThrottlerStorage(
      throttleClient(6, 1_500) as never,
    );
    expect(
      await blocked.increment('ip', 60_000, 5, 0, 'default'),
    ).toMatchObject({
      isBlocked: true,
      timeToBlockExpire: 2,
    });
  });

  it('starts the window on the first hit', async () => {
    const c = throttleClient(1, -1);
    const record = await new RedisThrottlerStorage(c as never).increment(
      'ip',
      60_000,
      5,
      0,
      'default',
    );
    expect(c.pexpire).toHaveBeenCalledWith('throttle:default:ip', 60_000);
    expect(record.timeToExpire).toBe(60);
  });

  it('falls back to local counters when Redis is down', async () => {
    const c = {
      status: 'wait',
      connect: jest.fn().mockRejectedValue(new Error('down')),
    };
    const storage = new RedisThrottlerStorage(c as never);
    const first = await storage.increment('ip', 60_000, 2, 0, 'default');
    await storage.increment('ip', 60_000, 2, 0, 'default');
    const third = await storage.increment('ip', 60_000, 2, 0, 'default');
    expect(first.totalHits).toBe(1);
    expect(third.isBlocked).toBe(true);
  });
});
