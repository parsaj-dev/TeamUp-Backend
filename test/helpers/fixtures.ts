import type { Person } from './app';

export async function createProject(
  owner: Person,
  overrides: Record<string, unknown> = {},
) {
  const res = await owner
    .post('/projects')
    .send({
      title: 'Campus Map',
      description: 'A map of campus vendors',
      requiredSkills: ['React'],
      tags: ['web'],
      ...overrides,
    })
    .expect(201);
  return res.body as { id: string; owner: { id: string }; members: any[] };
}

export async function createMilestone(
  person: Person,
  projectId: string,
  overrides: Record<string, unknown> = {},
) {
  const res = await person
    .post(`/projects/${projectId}/milestones`)
    .send({ title: 'Kickoff', date: '2027-02-01', ...overrides })
    .expect(201);
  return res.body as { id: string };
}

export async function createTask(
  person: Person,
  projectId: string,
  milestoneId: string,
  overrides: Record<string, unknown> = {},
) {
  const res = await person
    .post(`/projects/${projectId}/milestones/${milestoneId}/tasks`)
    .send({ name: 'Wire up the map', description: 'details', ...overrides })
    .expect(201);
  return res.body as { id: string };
}

/** Makes `member` a member of the project by way of apply + accept. */
export async function joinProject(
  owner: Person,
  member: Person,
  projectId: string,
) {
  const applied = await member
    .post(`/applications/apply/${projectId}`)
    .send({ roleAppliedFor: 'Developer' })
    .expect(201);
  await owner
    .patch(`/applications/${applied.body.id}/status`)
    .send({ status: 'Accepted' })
    .expect(200);
}

export const randomUuid = '00000000-0000-4000-8000-000000000000';
