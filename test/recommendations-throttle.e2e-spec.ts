import { startApp, TestContext } from './helpers/app';

// Own file: the throttler keys on client IP, so this needs a fresh app instance.
describe('Recommendations rate limit', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(() => ctx.close());

  it('rate limits the endpoint: 429 after 10 requests a minute', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"recommendations":[]}' } }],
          }),
        ),
      ),
    );
    const erin = ctx.as('erin');
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await erin.get('/recommendations/projects')).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
    const limited = await erin.get('/recommendations/projects');
    expect(limited.body).toMatchObject({ statusCode: 429 });
    fetchSpy.mockRestore();
  });
});
