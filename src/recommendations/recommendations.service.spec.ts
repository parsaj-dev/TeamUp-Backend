import { NotFoundException } from '@nestjs/common';
import { RecommendationsService } from './recommendations.service';

const USER = { id: 'u1' } as never;

function project(id: string, extra: object = {}) {
  return {
    id,
    title: `Project ${id}`,
    description: 'A description',
    requiredSkills: ['React'],
    tags: ['web'],
    ownerId: 'someone',
    memberships: [],
    ...extra,
  };
}

function llmResponse(content: unknown, status = 200) {
  return Promise.resolve(
    new Response(
      JSON.stringify({ choices: [{ message: { content } }] }),
      { status },
    ),
  );
}

function build(env: Record<string, string> = { GROQ_API_KEY: 'g-key' }) {
  const config = { get: jest.fn((k: string) => env[k]) };
  const profiles = {
    findByUserId: jest.fn().mockResolvedValue({
      skills: [{ name: 'React' }],
      interests: [{ name: 'Design' }],
      bio: 'I build things',
    }),
  };
  const projects = {
    findAll: jest.fn().mockResolvedValue({
      projects: [project('p1'), project('p2'), project('p3')],
      total: 3,
    }),
    findOne: jest.fn((id: string) => Promise.resolve(project(id))),
    mapProjectToDto: jest.fn((p: { id: string }) => ({ id: p.id })),
  };
  const service = new RecommendationsService(
    config as never,
    {} as never,
    profiles as never,
    projects as never,
  );
  return { service, profiles, projects };
}

let fetchMock: jest.SpyInstance;
beforeEach(() => {
  fetchMock = jest.spyOn(global, 'fetch');
});
afterEach(() => jest.restoreAllMocks());

const body = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body);
const url = (call: number) => fetchMock.mock.calls[call][0] as string;

describe('RecommendationsService: happy path and parsing', () => {
  it('returns mapped projects with at most two reasons each', async () => {
    const { service } = build();
    fetchMock.mockReturnValue(
      llmResponse(
        JSON.stringify({
          recommendations: [
            { projectId: 'p2', reasons: ['React Skill', 'Web', 'extra'] },
            { projectId: 'p1', reasons: ['Design'] },
          ],
        }),
      ),
    );
    const result = await service.getProjectRecommendations(USER);
    expect(result).toEqual([
      { project: { id: 'p2' }, reasons: ['React Skill', 'Web'] },
      { project: { id: 'p1' }, reasons: ['Design'] },
    ]);
    expect(url(0)).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer g-key');
    expect(body(0).model).toBe('llama-3.3-70b-versatile');
    expect(body(0).response_format).toEqual({ type: 'json_object' });
  });

  it('accepts a bare JSON array as well as the wrapped object', async () => {
    const { service } = build();
    fetchMock.mockReturnValue(
      llmResponse(JSON.stringify([{ projectId: 'p1', reasons: ['a'] }])),
    );
    await expect(service.getProjectRecommendations(USER)).resolves.toHaveLength(1);
  });

  it('only offers the model projects the user is not already part of', async () => {
    const { service, projects } = build();
    projects.findAll.mockResolvedValue({
      projects: [
        project('own', { ownerId: 'u1' }),
        project('joined', { memberships: [{ userId: 'u1' }] }),
        project('open'),
      ],
      total: 3,
    });
    fetchMock.mockReturnValue(llmResponse('{"recommendations":[]}'));
    await service.getProjectRecommendations(USER);
    const prompt: string = body(0).messages[0].content;
    expect(prompt).toContain('"open"');
    expect(prompt).not.toContain('"own"');
    expect(prompt).not.toContain('"joined"');
  });

  it('drops hallucinated ids, duplicates, and non-candidates; caps at five', async () => {
    const { service, projects } = build();
    projects.findAll.mockResolvedValue({
      projects: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => project(id)),
      total: 7,
    });
    fetchMock.mockReturnValue(
      llmResponse(
        JSON.stringify({
          recommendations: [
            { projectId: 'ghost', reasons: [] },
            { projectId: 'a', reasons: ['x'] },
            { projectId: 'a', reasons: ['dup'] },
            { projectId: 7, reasons: [] },
            ...['b', 'c', 'd', 'e', 'f', 'g'].map((projectId) => ({
              projectId,
              reasons: [],
            })),
          ],
        }),
      ),
    );
    const result = await service.getProjectRecommendations(USER);
    expect(result.map((r) => (r.project as { id: string }).id)).toEqual([
      'a', 'b', 'c', 'd', 'e',
    ]);
  });

  it('tolerates missing or malformed reasons', async () => {
    const { service } = build();
    fetchMock.mockReturnValue(
      llmResponse(
        JSON.stringify({
          recommendations: [
            { projectId: 'p1' },
            { projectId: 'p2', reasons: 'not-an-array' },
          ],
        }),
      ),
    );
    const result = await service.getProjectRecommendations(USER);
    expect(result.map((r) => r.reasons)).toEqual([[], []]);
  });

  it('skips recommendations whose project can no longer be loaded', async () => {
    const { service, projects } = build();
    projects.findOne.mockImplementation((id: string) =>
      id === 'p1' ? Promise.reject(new NotFoundException()) : Promise.resolve(project(id)),
    );
    fetchMock.mockReturnValue(
      llmResponse(
        JSON.stringify({
          recommendations: [
            { projectId: 'p1', reasons: [] },
            { projectId: 'p2', reasons: [] },
          ],
        }),
      ),
    );
    const result = await service.getProjectRecommendations(USER);
    expect(result).toHaveLength(1);
  });
});

describe('RecommendationsService: early exits', () => {
  it('returns [] without calling the LLM when no key is configured', async () => {
    const { service } = build({});
    await expect(service.getProjectRecommendations(USER)).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns [] when the profile does not exist', async () => {
    const { service, profiles } = build();
    profiles.findByUserId.mockRejectedValue(new NotFoundException());
    await expect(service.getProjectRecommendations(USER)).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('propagates unexpected profile failures as 500', async () => {
    const { service, profiles } = build();
    profiles.findByUserId.mockRejectedValue(new Error('db'));
    await expect(service.getProjectRecommendations(USER)).rejects.toMatchObject({
      status: 500,
    });
  });

  it('returns [] when there are no candidate projects', async () => {
    const { service, projects } = build();
    projects.findAll.mockResolvedValue({ projects: [], total: 0 });
    await expect(service.getProjectRecommendations(USER)).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('propagates project lookup failures as 500', async () => {
    const { service, projects } = build();
    projects.findAll.mockRejectedValue(new Error('db'));
    await expect(service.getProjectRecommendations(USER)).rejects.toMatchObject({
      status: 500,
    });
  });
});

describe('RecommendationsService: malformed model output and fallback', () => {
  const good = () =>
    llmResponse(JSON.stringify({ recommendations: [{ projectId: 'p1', reasons: ['ok'] }] }));

  it.each([
    ['invalid JSON', () => llmResponse('this is not json')],
    ['JSON without a recommendations array', () => llmResponse('{"foo":1}')],
    ['recommendations of the wrong type', () => llmResponse('{"recommendations":"p1"}')],
    ['empty content', () => llmResponse('')],
    ['no choices', () => Promise.resolve(new Response('{}', { status: 200 }))],
    ['a 429 from the provider', () => llmResponse('{}', 429)],
    ['a 500 from the provider', () => llmResponse('{}', 500)],
    ['a network error', () => Promise.reject(new TypeError('fetch failed'))],
  ])('falls through to the next model on %s', async (_label, bad) => {
    const { service } = build();
    fetchMock.mockImplementationOnce(bad).mockImplementationOnce(good);
    const result = await service.getProjectRecommendations(USER);
    expect(result).toHaveLength(1);
    expect(body(0).model).toBe('llama-3.3-70b-versatile');
    expect(body(1).model).toBe('qwen/qwen3-32b');
  });

  it('walks the whole groq chain, then returns [] when every model fails', async () => {
    const { service } = build();
    fetchMock.mockImplementation(() => llmResponse('nope'));
    await expect(service.getProjectRecommendations(USER)).resolves.toEqual([]);
    expect(fetchMock.mock.calls.map((_c, i) => body(i).model)).toEqual([
      'llama-3.3-70b-versatile',
      'qwen/qwen3-32b',
      'openai/gpt-oss-20b',
    ]);
  });

  it('asks reasoning models to hide their reasoning, and only them', async () => {
    const { service } = build();
    fetchMock.mockImplementation(() => llmResponse('nope'));
    await service.getProjectRecommendations(USER);
    expect(body(0).reasoning_format).toBeUndefined();
    expect(body(1).reasoning_format).toBe('hidden');
    expect(body(2).reasoning_format).toBe('hidden');
  });

  it('falls back across providers when the second provider has a key', async () => {
    const { service } = build({
      GROQ_API_KEY: 'g-key',
      GEMINI_API_KEY: 'm-key',
    });
    fetchMock.mockImplementation((u: string) =>
      u.includes('groq') ? llmResponse('nope') : good(),
    );
    const result = await service.getProjectRecommendations(USER);
    expect(result).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(url(3)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe('Bearer m-key');
    expect(body(3).reasoning_format).toBeUndefined();
  });

  it('honours LLM_PROVIDER=gemini and an LLM_MODEL override', async () => {
    const { service } = build({
      LLM_PROVIDER: 'GEMINI',
      GEMINI_API_KEY: 'm-key',
      LLM_MODEL: ' gemini-a , gemini-b ',
    });
    fetchMock.mockImplementationOnce(() => llmResponse('nope')).mockImplementation(good);
    await service.getProjectRecommendations(USER);
    expect(url(0)).toContain('generativelanguage');
    expect([body(0).model, body(1).model]).toEqual(['gemini-a', 'gemini-b']);
  });

  it('treats an unknown LLM_PROVIDER as groq', async () => {
    const { service } = build({ LLM_PROVIDER: 'bogus', GROQ_API_KEY: 'k' });
    fetchMock.mockImplementation(good);
    await service.getProjectRecommendations(USER);
    expect(url(0)).toContain('api.groq.com');
  });
});
