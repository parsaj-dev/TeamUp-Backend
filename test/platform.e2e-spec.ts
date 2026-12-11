import { DataSource } from 'typeorm';
import { startApp, TestContext } from './helpers/app';

describe('Platform behaviour: health, docs, headers, errors, rate limits', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(() => ctx.close());

  it('GET /health is public and reports version', async () => {
    const res = await ctx.http().get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok' });
    expect(res.body.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(typeof res.body.uptime).toBe('number');
  });

  it('GET /health/ready checks the database', async () => {
    const res = await ctx.http().get('/health/ready').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('GET /health/ready is 503 when the database is unreachable', async () => {
    const ds = ctx.app.get(DataSource);
    const spy = jest
      .spyOn(ds, 'query')
      .mockRejectedValueOnce(new Error('down'));
    const res = await ctx.http().get('/health/ready').expect(503);
    expect(res.body).toMatchObject({ statusCode: 503 });
    spy.mockRestore();
  });

  it('serves Swagger at /docs', async () => {
    await ctx.http().get('/docs').expect(200);
    const json = await ctx.http().get('/docs-json').expect(200);
    expect(json.body.paths['/projects']).toBeDefined();
  });

  it('sets security headers and a request id', async () => {
    const res = await ctx.http().get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const echoed = await ctx
      .http()
      .get('/health')
      .set('x-request-id', 'trace-42');
    expect(echoed.headers['x-request-id']).toBe('trace-42');
  });

  it('allows only configured CORS origins and exposes the request id', async () => {
    const ok = await ctx
      .http()
      .options('/projects')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET');
    expect(ok.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );
    const bad = await ctx
      .http()
      .get('/health')
      .set('Origin', 'https://evil.example.com');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    const exposed = await ctx
      .http()
      .get('/health')
      .set('Origin', 'http://localhost:5173');
    expect(exposed.headers['access-control-expose-headers']).toContain(
      'x-request-id',
    );
  });

  it('errors share one shape: 404, 400, 401', async () => {
    for (const [path, status] of [
      ['/nope', 404],
      ['/projects/xyz', 400],
      ['/users/me', 401],
    ] as const) {
      const res = await ctx.http().get(path);
      expect(res.status).toBe(status);
      expect(res.body).toMatchObject({ statusCode: status });
      expect(typeof res.body.error).toBe('string');
      expect(res.body.requestId).toBe(res.headers['x-request-id']);
    }
  });

  it('rejects oversized JSON bodies with 413 and malformed JSON with 400', async () => {
    const big = await ctx
      .as('alice')
      .post('/projects')
      .send({ title: 't', description: 'x'.repeat(200_000) });
    expect(big.status).toBe(413);
    const bad = await ctx
      .as('alice')
      .post('/projects')
      .set('Content-Type', 'application/json')
      .send('{"title":');
    expect(bad.status).toBe(400);
  });
});
