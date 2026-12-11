import { startApp, TestContext } from './helpers/app';
import { createProject, joinProject, randomUuid } from './helpers/fixtures';

describe('Projects', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(() => ctx.close());

  describe('lifecycle', () => {
    it('create -> read -> update -> list -> delete', async () => {
      const alice = ctx.as('alice');
      const aliceId = await alice.id();

      const created = await alice
        .post('/projects')
        .send({
          title: 'Campus Map',
          description: 'Vendors on a map',
          requiredSkills: ['React', 'NestJS'],
          tags: ['web'],
          milestones: [
            { title: 'Later', date: '2027-06-01' },
            { title: 'Sooner', date: '2027-02-01' },
          ],
        })
        .expect(201);
      const id = created.body.id;
      expect(created.body.owner.id).toBe(aliceId);
      expect(created.body.members).toHaveLength(1);
      expect(created.body.members[0]).toMatchObject({
        userId: aliceId,
        role: 'Owner',
      });
      expect(created.body.milestones.map((m: any) => m.title)).toEqual([
        'Sooner',
        'Later',
      ]);

      const read = await ctx.http().get(`/projects/${id}`).expect(200);
      expect(read.body.title).toBe('Campus Map');

      const updated = await alice
        .patch(`/projects/${id}`)
        .send({ title: 'Campus Map v2', tags: [] })
        .expect(200);
      expect(updated.body).toMatchObject({ title: 'Campus Map v2', tags: [] });
      expect(updated.body.requiredSkills).toEqual(['React', 'NestJS']);

      const list = await ctx.http().get('/projects?search=v2').expect(200);
      expect(list.body.total).toBe(1);

      const mine = await alice.get('/projects/me').expect(200);
      expect(mine.body.map((p: any) => p.id)).toContain(id);

      await alice.delete(`/projects/${id}`).expect(204);
      await ctx.http().get(`/projects/${id}`).expect(404);
    });

    it('lists publicly, filters, and paginates', async () => {
      const bob = ctx.as('bob');
      await createProject(bob, {
        title: 'Alpha',
        requiredSkills: ['Go'],
        tags: ['api'],
      });
      await createProject(bob, {
        title: 'Beta',
        requiredSkills: ['Rust'],
        tags: ['cli'],
      });
      const bySkill = await ctx.http().get('/projects?skill=rust').expect(200);
      expect(bySkill.body.projects.map((p: any) => p.title)).toEqual(['Beta']);
      const byTag = await ctx.http().get('/projects?tag=API').expect(200);
      expect(byTag.body.projects.map((p: any) => p.title)).toEqual(['Alpha']);
      const page = await ctx.http().get('/projects?take=1&skip=0').expect(200);
      expect(page.body.projects).toHaveLength(1);
      expect(page.body.total).toBeGreaterThanOrEqual(2);
    });

    it('public project responses never expose emails or Cognito subs', async () => {
      const carol = ctx.as('carol');
      const project = await createProject(carol);
      const body = JSON.stringify(
        (await ctx.http().get(`/projects/${project.id}`).expect(200)).body,
      );
      expect(body).not.toContain('@example.com');
      expect(body).not.toContain('sub-carol');
      const list = JSON.stringify(
        (await ctx.http().get('/projects').expect(200)).body,
      );
      expect(list).not.toContain('@example.com');
    });
  });

  describe('validation', () => {
    it.each([
      ['missing title', { description: 'd' }],
      ['empty title', { title: '', description: 'd' }],
      ['missing description', { title: 't' }],
      [
        'non-array skills',
        { title: 't', description: 'd', requiredSkills: 'React' },
      ],
      ['bad date', { title: 't', description: 'd', startDate: 'tomorrow' }],
      [
        'bad milestone',
        {
          title: 't',
          description: 'd',
          milestones: [{ title: 'x', date: 'nope' }],
        },
      ],
    ])('400 for %s', async (_label, body) => {
      const res = await ctx
        .as('alice')
        .post('/projects')
        .send(body)
        .expect(400);
      expect(res.body).toMatchObject({ statusCode: 400, error: 'Bad Request' });
      expect(Array.isArray(res.body.message)).toBe(true);
    });

    it('strips unknown properties instead of persisting them', async () => {
      const res = await ctx
        .as('alice')
        .post('/projects')
        .send({
          title: 't',
          description: 'd',
          ownerId: randomUuid,
          id: randomUuid,
        })
        .expect(201);
      expect(res.body.id).not.toBe(randomUuid);
      expect(res.body.owner.id).not.toBe(randomUuid);
    });

    it('400 for a malformed id and 404 for an unknown one', async () => {
      await ctx.http().get('/projects/not-a-uuid').expect(400);
      await ctx.http().get(`/projects/${randomUuid}`).expect(404);
    });

    it('401 when creating without a token', async () => {
      await ctx
        .http()
        .post('/projects')
        .send({ title: 't', description: 'd' })
        .expect(401);
    });
  });

  describe('ownership: owner vs member vs outsider', () => {
    let projectId: string;
    let ownerId: string, memberId: string, outsiderId: string, extraId: string;
    const owner = () => ctx.as('olivia');
    const member = () => ctx.as('mark');
    const outsider = () => ctx.as('otto');

    beforeAll(async () => {
      ownerId = await owner().id();
      memberId = await member().id();
      outsiderId = await outsider().id();
      extraId = await ctx.as('extra').id();
      projectId = (await createProject(owner())).id;
      await joinProject(owner(), member(), projectId);
    });

    it('only the owner can update the project', async () => {
      await member()
        .patch(`/projects/${projectId}`)
        .send({ title: 'x' })
        .expect(403);
      await outsider()
        .patch(`/projects/${projectId}`)
        .send({ title: 'x' })
        .expect(403);
      await ctx
        .http()
        .patch(`/projects/${projectId}`)
        .send({ title: 'x' })
        .expect(401);
      await owner()
        .patch(`/projects/${projectId}`)
        .send({ title: 'Renamed' })
        .expect(200);
    });

    it('cannot reassign ownership through update', async () => {
      await owner()
        .patch(`/projects/${projectId}`)
        .send({ ownerId: outsiderId })
        .expect(200);
      const read = await ctx.http().get(`/projects/${projectId}`).expect(200);
      expect(read.body.owner.id).toBe(ownerId);
    });

    it('only the owner can add members or change roles', async () => {
      const body = { userId: extraId, role: 'Member' };
      await member()
        .post(`/projects/${projectId}/members`)
        .send(body)
        .expect(403);
      await outsider()
        .post(`/projects/${projectId}/members`)
        .send(body)
        .expect(403);
      await member()
        .patch(`/projects/${projectId}/members/${memberId}`)
        .send({ role: 'Mentor' })
        .expect(403);
      await owner()
        .post(`/projects/${projectId}/members`)
        .send(body)
        .expect(201);
      await owner()
        .post(`/projects/${projectId}/members`)
        .send(body)
        .expect(400);
      const changed = await owner()
        .patch(`/projects/${projectId}/members/${extraId}`)
        .send({ role: 'Mentor' })
        .expect(200);
      expect(changed.body.role).toBe('Mentor');
    });

    it('nobody can be made a second Owner and the owner cannot be demoted', async () => {
      await owner()
        .patch(`/projects/${projectId}/members/${memberId}`)
        .send({ role: 'Owner' })
        .expect(400);
      await owner()
        .patch(`/projects/${projectId}/members/${ownerId}`)
        .send({ role: 'Member' })
        .expect(400);
    });

    it('an invalid role is a validation error', async () => {
      await owner()
        .patch(`/projects/${projectId}/members/${memberId}`)
        .send({ role: 'Emperor' })
        .expect(400);
    });

    it('only the owner can invite', async () => {
      await member()
        .post(`/projects/${projectId}/invite`)
        .send({ userId: outsiderId })
        .expect(403);
      await outsider()
        .post(`/projects/${projectId}/invite`)
        .send({ userId: outsiderId })
        .expect(403);
    });

    it('members can leave; others cannot remove members; the owner cannot leave', async () => {
      await outsider()
        .delete(`/projects/${projectId}/members/${memberId}`)
        .expect(403);
      await member()
        .delete(`/projects/${projectId}/members/${ownerId}`)
        .expect(403);
      await owner()
        .delete(`/projects/${projectId}/members/${ownerId}`)
        .expect(400);
      await member()
        .delete(`/projects/${projectId}/members/${memberId}`)
        .expect(204);
      await member()
        .delete(`/projects/${projectId}/members/${memberId}`)
        .expect(404);
    });

    it('only the owner can delete the project', async () => {
      await outsider().delete(`/projects/${projectId}`).expect(403);
      await ctx.http().delete(`/projects/${projectId}`).expect(401);
      await owner().delete(`/projects/${projectId}`).expect(204);
    });
  });
});
