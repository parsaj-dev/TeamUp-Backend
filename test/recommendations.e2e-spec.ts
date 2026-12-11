import { startApp, TestContext } from './helpers/app';
import { createProject } from './helpers/fixtures';

function llm(content: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
    }),
  );
}

describe('Recommendations', () => {
  let ctx: TestContext;
  let fetchSpy: jest.SpyInstance;
  let projectA: string;

  beforeAll(async () => {
    ctx = await startApp();
    projectA = (await createProject(ctx.as('bob'), { title: 'React Map' })).id;
    await createProject(ctx.as('bob'), { title: 'Other' });
    await ctx
      .as('alice')
      .patch('/profiles/me')
      .send({ skills: ['React'] })
      .expect(200);
  });
  afterAll(() => ctx.close());

  beforeEach(() => {
    fetchSpy = jest.spyOn(global, 'fetch');
  });
  afterEach(() => fetchSpy.mockRestore());

  it('401 without a token', async () => {
    await ctx.http().get('/recommendations/projects').expect(401);
  });

  it('returns LLM-ranked projects (HTTP to the provider mocked)', async () => {
    fetchSpy.mockImplementation(() =>
      llm(
        JSON.stringify({
          recommendations: [{ projectId: projectA, reasons: ['React Skill'] }],
        }),
      ),
    );
    const res = await ctx
      .as('alice')
      .get('/recommendations/projects')
      .expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].project.title).toBe('React Map');
    expect(res.body[0].reasons).toEqual(['React Skill']);
    expect(JSON.stringify(res.body)).not.toContain('@example.com');
  });

  it('falls back to the next model when the first returns garbage', async () => {
    fetchSpy
      .mockImplementationOnce(() => llm('garbage'))
      .mockImplementation(() =>
        llm(
          JSON.stringify({
            recommendations: [{ projectId: projectA, reasons: [] }],
          }),
        ),
      );
    const res = await ctx
      .as('carol')
      .get('/recommendations/projects')
      .expect(200);
    expect(res.body).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('answers 200 from the rule-based ranking when every model fails', async () => {
    fetchSpy.mockImplementation(() =>
      Promise.reject(new TypeError('fetch failed')),
    );
    const res = await ctx
      .as('dave')
      .get('/recommendations/projects')
      .expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.headers['x-recommendations-source']).toBe('rules');
  });
});
