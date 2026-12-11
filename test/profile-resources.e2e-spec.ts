import { startApp, TestContext } from './helpers/app';
import { createProject, randomUuid } from './helpers/fixtures';

describe('Profile, work experiences, portfolio items, bookmarks', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(() => ctx.close());

  const alice = () => ctx.as('alice');
  const bob = () => ctx.as('bob');

  describe('profile', () => {
    it('401 without a token', async () => {
      await ctx.http().get('/profiles/me').expect(401);
      await ctx.http().patch('/profiles/me').send({}).expect(401);
    });

    it('updates profile fields, names, skills and interests', async () => {
      const res = await alice()
        .patch('/profiles/me')
        .send({
          bio: 'Hello',
          program: 'Software Development',
          firstName: 'Alicia',
          skills: ['React', 'NestJS'],
          interests: ['Design'],
        })
        .expect(200);
      expect(res.body.bio).toBe('Hello');
      expect(res.body.skills.map((s: any) => s.name).sort()).toEqual([
        'NestJS',
        'React',
      ]);
      const me = await alice().get('/users/me').expect(200);
      expect(me.body.firstName).toBe('Alicia');

      const cleared = await alice()
        .patch('/profiles/me')
        .send({ skills: [] })
        .expect(200);
      expect(cleared.body.skills).toEqual([]);
      expect(cleared.body.interests).toHaveLength(1);
    });

    it('reuses skills across users instead of duplicating them', async () => {
      await alice()
        .patch('/profiles/me')
        .send({ skills: ['Go'] })
        .expect(200);
      await bob()
        .patch('/profiles/me')
        .send({ skills: ['Go'] })
        .expect(200);
      const skills = await alice().get('/skills').expect(200);
      expect(skills.body.filter((s: any) => s.name === 'Go')).toHaveLength(1);
    });

    it('validates input', async () => {
      await alice()
        .patch('/profiles/me')
        .send({ avatarUrl: 'not a url' })
        .expect(400);
      await alice()
        .patch('/profiles/me')
        .send({ skills: [''] })
        .expect(400);
      await alice().patch('/profiles/me').send({ firstName: '' }).expect(400);
    });

    it('cannot write another user’s profile through body fields', async () => {
      const bobId = await bob().id();
      const bobProfile = (await bob().get('/profiles/me').expect(200)).body;
      await alice()
        .patch('/profiles/me')
        .send({ userId: bobId, id: bobProfile.id, bio: 'mine' })
        .expect(200);
      const after = (await bob().get('/profiles/me').expect(200)).body;
      expect(after.bio).not.toBe('mine');
      expect(after.userId).toBe(bobId);
    });

    it('completes signup', async () => {
      const res = await alice()
        .post('/profiles/me/complete-signup')
        .send({
          userType: 'Undergraduate',
          program: 'CS',
          signupExperience: 'Some',
          skills: ['Rust'],
          interests: ['Games'],
        })
        .expect(201);
      expect(res.body).toMatchObject({
        userType: 'Undergraduate',
        program: 'CS',
      });
      await alice()
        .post('/profiles/me/complete-signup')
        .send({ userType: 'x' })
        .expect(400);
    });

    it('other users’ profiles never expose email or Cognito sub', async () => {
      const aliceId = await alice().id();
      const res = await bob().get(`/users/${aliceId}`).expect(200);
      expect(JSON.stringify(res.body)).not.toContain('@example.com');
      expect(res.body.cognitoSub).toBeUndefined();
      const self = await alice().get('/users/me').expect(200);
      expect(self.body.email).toBe('alice@example.com');
      await bob().get(`/users/${randomUuid}`).expect(404);
      const list = await bob().get('/users').expect(200);
      expect(JSON.stringify(list.body)).not.toContain('@example.com');
      await ctx.http().get('/users').expect(401);
    });
  });

  describe.each([
    {
      label: 'work experiences',
      base: '/profiles/me/work-experiences',
      create: {
        dateRange: '2024',
        workName: 'Intern',
        description: 'Did things',
      },
      patch: { workName: 'Senior Intern' },
      field: 'workName',
      invalid: { dateRange: '2024' },
    },
    {
      label: 'portfolio items',
      base: '/profiles/me/portfolio-projects',
      create: { title: 'Blog', description: 'My blog', tags: ['react'] },
      patch: { title: 'Blog v2' },
      field: 'title',
      invalid: { title: '' },
    },
  ])('$label', ({ base, create, patch, field, invalid }) => {
    it('CRUD for the owner, 401 without a token', async () => {
      await ctx.http().post(base).send(create).expect(401);
      const created = await alice().post(base).send(create).expect(201);
      const id = created.body.id;
      const updated = await alice()
        .patch(`${base}/${id}`)
        .send(patch)
        .expect(200);
      expect(updated.body[field]).toBe((patch as any)[field]);
      await alice().delete(`${base}/${id}`).expect(204);
      await alice().delete(`${base}/${id}`).expect(404);
    });

    it('validates input and ids', async () => {
      await alice().post(base).send(invalid).expect(400);
      await alice().patch(`${base}/not-a-uuid`).send(patch).expect(400);
      await alice().patch(`${base}/${randomUuid}`).send(patch).expect(404);
    });

    it('IDOR: another user cannot update or delete my item', async () => {
      const mine = await alice().post(base).send(create).expect(201);
      const id = mine.body.id;
      await bob().patch(`${base}/${id}`).send(patch).expect(403);
      await bob().delete(`${base}/${id}`).expect(403);
      const stillThere = await alice().get('/profiles/me').expect(200);
      const key = base.includes('work')
        ? 'workExperiences'
        : 'portfolioProjects';
      const item = stillThere.body[key].find((x: any) => x.id === id);
      expect(item[field]).toBe((create as any)[field]);
    });

    it('bob’s list never contains alice’s items', async () => {
      if (base.includes('work')) {
        const list = await bob().get(base).expect(200);
        expect(list.body).toEqual([]);
      } else {
        const res = await bob().get('/profiles/me').expect(200);
        expect(res.body.portfolioProjects).toEqual([]);
      }
    });
  });

  describe('bookmarks', () => {
    it('add (idempotent), list, remove', async () => {
      const project = await createProject(bob());
      const url = `/users/me/bookmarks/project/${project.id}`;
      await ctx.http().post(url).expect(401);
      const first = await alice().post(url).expect(201);
      const second = await alice().post(url).expect(201);
      expect(second.body.id).toBe(first.body.id);
      expect(JSON.stringify(first.body)).not.toContain('@example.com');
      const list = await alice().get('/users/me/bookmarks').expect(200);
      expect(list.body).toHaveLength(1);
      await alice().delete(url).expect(204);
      await alice().delete(url).expect(404);
    });

    it('IDOR: bookmarks are per user', async () => {
      const project = await createProject(bob());
      const url = `/users/me/bookmarks/project/${project.id}`;
      await alice().post(url).expect(201);
      expect((await bob().get('/users/me/bookmarks').expect(200)).body).toEqual(
        [],
      );
      await bob().delete(url).expect(404);
      expect(
        (await alice().get('/users/me/bookmarks').expect(200)).body,
      ).toHaveLength(1);
    });

    it('404 for an unknown project, 400 for a bad id', async () => {
      await alice()
        .post(`/users/me/bookmarks/project/${randomUuid}`)
        .expect(404);
      await alice().post('/users/me/bookmarks/project/nope').expect(400);
    });
  });
});
