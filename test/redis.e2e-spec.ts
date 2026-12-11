import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { RedisCacheStore } from '../src/cache/redis-cache.store';
import { RedisThrottlerStorage } from '../src/cache/redis-throttler.storage';
import { createRedisClient } from '../src/cache/redis.client';
import { startApp, TestContext } from './helpers/app';
import { createProject } from './helpers/fixtures';

// Integration tests against a real Redis, DB index 1 (never DB 0).
const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/1';
const llm = (content: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify({ choices: [{ message: { content } }] })),
  );

let raw: Redis;
beforeAll(() => {
  raw = new Redis(REDIS_URL);
});
afterAll(() => raw.quit());
beforeEach(() => raw.flushdb());

describe('RedisCacheStore against real Redis', () => {
  it('round-trips, expires and deletes', async () => {
    const client = createRedisClient(REDIS_URL);
    const store = new RedisCacheStore(client);
    await store.set('t:a', 'hello', 1);
    expect(await store.get('t:a')).toBe('hello');
    expect(await raw.ttl('t:a')).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 1_100));
    expect(await store.get('t:a')).toBeNull();
    await store.set('t:b', 'x', 60);
    await store.del('t:b');
    expect(await store.get('t:b')).toBeNull();
    expect(await store.health()).toBe('up');
    client.disconnect();
  });

  it('fails fast and quietly when Redis is unreachable', async () => {
    const client = createRedisClient('redis://127.0.0.1:1');
    const store = new RedisCacheStore(client);
    const started = Date.now();
    expect(await store.get('k')).toBeNull();
    await store.set('k', 'v', 10);
    expect(await store.health()).toBe('down');
    expect(Date.now() - started).toBeLessThan(5_000);
    client.disconnect();
  });
});

describe('RedisThrottlerStorage against real Redis', () => {
  it('shares counters between instances and expires the window', async () => {
    const a = createRedisClient(REDIS_URL);
    const b = createRedisClient(REDIS_URL);
    const one = new RedisThrottlerStorage(a);
    const two = new RedisThrottlerStorage(b);
    await one.increment('ip', 1_000, 2, 0, 'default');
    await two.increment('ip', 1_000, 2, 0, 'default');
    const third = await one.increment('ip', 1_000, 2, 0, 'default');
    expect(third).toMatchObject({ totalHits: 3, isBlocked: true });
    await new Promise((r) => setTimeout(r, 1_100));
    expect((await two.increment('ip', 1_000, 2, 0, 'default')).totalHits).toBe(
      1,
    );
    a.disconnect();
    b.disconnect();
  });
});

describe('Recommendations cache through the HTTP API (real Redis)', () => {
  let ctx: TestContext;
  let projectId: string;
  let fetchSpy: jest.SpyInstance;

  beforeAll(async () => {
    ctx = await startApp({
      REDIS_URL,
      RECOMMENDATIONS_CACHE_TTL_SECONDS: '600',
    });
    await raw.flushdb();
    projectId = (await createProject(ctx.as('bob'), { title: 'Mapper' })).id;
    await ctx
      .as('alice')
      .patch('/profiles/me')
      .send({ skills: ['React'] })
      .expect(200);
  });
  afterAll(() => ctx.close());
  beforeEach(() => {
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      llm(
        JSON.stringify({
          recommendations: [{ projectId, reasons: ['React'] }],
        }),
      ),
    );
  });
  afterEach(() => fetchSpy.mockRestore());

  it('MISS then HIT, with one LLM call and the header exposed to browsers', async () => {
    const alice = ctx.as('alice');
    const first = await alice.get('/recommendations/projects').expect(200);
    expect(first.headers['x-cache']).toBe('MISS');
    const second = await alice.get('/recommendations/projects').expect(200);
    expect(second.headers['x-cache']).toBe('HIT');
    expect(second.body).toEqual(first.body);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const ttl = await raw.ttl(`rec:${await alice.id()}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(600);

    const preflightish = await ctx
      .http()
      .get('/health')
      .set('Origin', 'http://localhost:5173');
    expect(preflightish.headers['access-control-expose-headers']).toContain(
      'x-cache',
    );
  });

  it('a profile change invalidates the cached entry', async () => {
    const alice = ctx.as('alice');
    await alice.get('/recommendations/projects').expect(200);
    const key = `rec:${await alice.id()}`;
    expect(await raw.exists(key)).toBe(1);
    await alice
      .patch('/profiles/me')
      .send({ interests: ['Maps'] })
      .expect(200);
    expect(await raw.exists(key)).toBe(0);
    const after = await alice.get('/recommendations/projects').expect(200);
    expect(after.headers['x-cache']).toBe('MISS');
  });

  it('a new candidate project is a miss even without invalidation', async () => {
    const alice = ctx.as('alice');
    await alice.get('/recommendations/projects').expect(200);
    await createProject(ctx.as('bob'), { title: 'Brand new' });
    const after = await alice.get('/recommendations/projects').expect(200);
    expect(after.headers['x-cache']).toBe('MISS');
  });

  it('keeps entries per user', async () => {
    const carol = ctx.as('carol');
    const res = await carol.get('/recommendations/projects').expect(200);
    expect(res.headers['x-cache']).toBe('MISS');
  });

  it('/health/ready reports redis up', async () => {
    const res = await ctx.http().get('/health/ready').expect(200);
    expect(res.body).toEqual({ status: 'ok', database: 'up', redis: 'up' });
  });

  it('uses Redis for rate limit counters', async () => {
    await ctx.as('alice').get('/recommendations/projects').expect(200);
    const keys = await raw.keys('throttle:*');
    expect(keys.length).toBeGreaterThan(0);
  });
});

describe('Redis outage never fails requests', () => {
  let ctx: TestContext;
  let fetchSpy: jest.SpyInstance;
  beforeAll(async () => {
    ctx = await startApp({ REDIS_URL: 'redis://127.0.0.1:1' });
  });
  afterAll(() => ctx.close());
  afterEach(() => fetchSpy?.mockRestore());

  it('recommendations fall through to the LLM on every request', async () => {
    const project = await createProject(ctx.as('bob'));
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      llm(
        JSON.stringify({
          recommendations: [{ projectId: project.id, reasons: [] }],
        }),
      ),
    );
    const alice = ctx.as('alice');
    const first = await alice.get('/recommendations/projects').expect(200);
    const second = await alice.get('/recommendations/projects').expect(200);
    expect(first.body).toHaveLength(1);
    expect(first.headers['x-cache']).toBe('MISS');
    expect(second.headers['x-cache']).toBe('MISS');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('ordinary requests and profile updates still work', async () => {
    await ctx
      .as('alice')
      .patch('/profiles/me')
      .send({ bio: 'still fine' })
      .expect(200);
    await ctx.http().get('/projects').expect(200);
  });

  it('/health/ready is 200 "degraded", not 503', async () => {
    const res = await ctx.http().get('/health/ready').expect(200);
    expect(res.body).toEqual({
      status: 'degraded',
      database: 'up',
      redis: 'down',
    });
  });

  it('/health/ready is still 503 when the database is down', async () => {
    const spy = jest
      .spyOn(ctx.app.get(DataSource), 'query')
      .mockRejectedValueOnce(new Error('x'));
    await ctx.http().get('/health/ready').expect(503);
    spy.mockRestore();
  });
});
