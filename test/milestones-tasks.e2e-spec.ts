import { startApp, TestContext } from './helpers/app';
import {
  createMilestone,
  createProject,
  createTask,
  joinProject,
  randomUuid,
} from './helpers/fixtures';

describe('Milestones and tasks', () => {
  let ctx: TestContext;
  let projectId: string;
  let otherProjectId: string;
  let memberId: string;
  let outsiderId: string;
  const owner = () => ctx.as('olga');
  const member = () => ctx.as('milo');
  const outsider = () => ctx.as('ozzy');

  beforeAll(async () => {
    ctx = await startApp();
    await owner().id();
    memberId = await member().id();
    outsiderId = await outsider().id();
    projectId = (await createProject(owner())).id;
    otherProjectId = (await createProject(ctx.as('someone-else'))).id;
    await joinProject(owner(), member(), projectId);
  });
  afterAll(() => ctx.close());

  describe('milestone lifecycle (owner and member may manage)', () => {
    it('create / list / read / update / delete', async () => {
      const created = await member()
        .post(`/projects/${projectId}/milestones`)
        .send({ title: 'Design', date: '2027-03-01' })
        .expect(201);
      expect(created.body).toMatchObject({ title: 'Design', projectId });
      const id = created.body.id;

      const list = await owner()
        .get(`/projects/${projectId}/milestones`)
        .expect(200);
      expect(list.body.map((m: any) => m.id)).toContain(id);
      await owner().get(`/projects/${projectId}/milestones/${id}`).expect(200);

      const updated = await owner()
        .patch(`/projects/${projectId}/milestones/${id}`)
        .send({ title: 'Design v2', date: '2027-04-01' })
        .expect(200);
      expect(updated.body.title).toBe('Design v2');

      await owner()
        .delete(`/projects/${projectId}/milestones/${id}`)
        .expect(204);
      await owner().get(`/projects/${projectId}/milestones/${id}`).expect(404);
    });

    it('activating one milestone deactivates the others', async () => {
      const a = await createMilestone(owner(), projectId, { title: 'A' });
      const b = await createMilestone(owner(), projectId, { title: 'B' });
      await owner()
        .patch(`/projects/${projectId}/milestones/${a.id}/activate`)
        .expect(200);
      await member()
        .patch(`/projects/${projectId}/milestones/${b.id}/activate`)
        .expect(200);
      const list = await owner()
        .get(`/projects/${projectId}/milestones`)
        .expect(200);
      const active = list.body
        .filter((m: any) => m.active)
        .map((m: any) => m.id);
      expect(active).toEqual([b.id]);
    });

    it('validates input', async () => {
      await owner()
        .post(`/projects/${projectId}/milestones`)
        .send({ title: 'x' })
        .expect(400);
      await owner()
        .post(`/projects/${projectId}/milestones`)
        .send({ title: 'x', date: 'soon' })
        .expect(400);
      await owner()
        .post(`/projects/${projectId}/milestones`)
        .send({ date: '2027-01-01' })
        .expect(400);
    });
  });

  describe('milestone IDOR', () => {
    let milestoneId: string;
    beforeAll(async () => {
      milestoneId = (
        await createMilestone(owner(), projectId, { title: 'Private' })
      ).id;
    });

    it('401 without a token', async () => {
      await ctx.http().get(`/projects/${projectId}/milestones`).expect(401);
    });

    it('an outsider can neither read nor write milestones', async () => {
      const base = `/projects/${projectId}/milestones`;
      await outsider().get(base).expect(403);
      await outsider().get(`${base}/${milestoneId}`).expect(403);
      await outsider()
        .post(base)
        .send({ title: 'x', date: '2027-01-01' })
        .expect(403);
      await outsider()
        .patch(`${base}/${milestoneId}`)
        .send({ title: 'pwned' })
        .expect(403);
      await outsider().patch(`${base}/${milestoneId}/activate`).expect(403);
      await outsider().delete(`${base}/${milestoneId}`).expect(403);
      const still = await owner().get(`${base}/${milestoneId}`).expect(200);
      expect(still.body.title).toBe('Private');
    });

    it('the project id in the URL cannot be swapped to reach another project’s milestone', async () => {
      // Caller owns `projectId` but the milestone belongs to a project they do not own.
      const foreign = await createMilestone(
        ctx.as('someone-else'),
        otherProjectId,
      );
      const base = `/projects/${projectId}/milestones`;
      await owner().get(`${base}/${foreign.id}`).expect(404);
      await owner()
        .patch(`${base}/${foreign.id}`)
        .send({ title: 'pwned' })
        .expect(404);
      await owner().patch(`${base}/${foreign.id}/activate`).expect(404);
      await owner().delete(`${base}/${foreign.id}`).expect(404);
      const intact = await ctx
        .as('someone-else')
        .get(`/projects/${otherProjectId}/milestones/${foreign.id}`)
        .expect(200);
      expect(intact.body.title).toBe('Kickoff');
    });

    it('unknown ids are 404 and malformed ids 400', async () => {
      await owner()
        .get(`/projects/${projectId}/milestones/${randomUuid}`)
        .expect(404);
      await owner().get(`/projects/${projectId}/milestones/nope`).expect(400);
      await owner().get(`/projects/${randomUuid}/milestones`).expect(404);
    });
  });

  describe('tasks', () => {
    let milestoneId: string;
    let taskUrl: (id?: string) => string;
    beforeAll(async () => {
      milestoneId = (
        await createMilestone(owner(), projectId, { title: 'Tasks' })
      ).id;
      taskUrl = (id = '') =>
        `/projects/${projectId}/milestones/${milestoneId}/tasks${id ? `/${id}` : ''}`;
    });

    it('create / list / read / update / delete with default status', async () => {
      const created = await member()
        .post(taskUrl())
        .send({ name: 'Build it', description: 'd' })
        .expect(201);
      expect(created.body).toMatchObject({
        name: 'Build it',
        status: 'To Do',
        assignee: null,
      });
      const id = created.body.id;

      const list = await owner().get(taskUrl()).expect(200);
      expect(list.body.map((t: any) => t.id)).toContain(id);
      await owner().get(taskUrl(id)).expect(200);

      const updated = await owner()
        .patch(taskUrl(id))
        .send({ status: 'In Progress', name: 'Build it well' })
        .expect(200);
      expect(updated.body).toMatchObject({
        status: 'In Progress',
        name: 'Build it well',
      });

      await owner().delete(taskUrl(id)).expect(204);
      await owner().get(taskUrl(id)).expect(404);
    });

    it('assigns only project members and can unassign', async () => {
      const task = await createTask(owner(), projectId, milestoneId);
      const assigned = await owner()
        .patch(`${taskUrl(task.id)}/assign`)
        .send({ assigneeId: memberId })
        .expect(200);
      expect(assigned.body.assignee).toMatchObject({ id: memberId });
      expect(JSON.stringify(assigned.body)).not.toContain('@example.com');
      await owner()
        .patch(`${taskUrl(task.id)}/assign`)
        .send({ assigneeId: outsiderId })
        .expect(400);
      await owner()
        .patch(`${taskUrl(task.id)}/assign`)
        .send({ assigneeId: randomUuid })
        .expect(404);
      const cleared = await owner()
        .patch(`${taskUrl(task.id)}/assign`)
        .send({ assigneeId: null })
        .expect(200);
      expect(cleared.body.assignee).toBeNull();
      await owner()
        .post(taskUrl())
        .send({ name: 'x', description: 'd', assigneeId: outsiderId })
        .expect(400);
    });

    it('validates input', async () => {
      await owner().post(taskUrl()).send({}).expect(400);
      await owner()
        .post(taskUrl())
        .send({ name: 'x', description: 'd', status: 'Someday' })
        .expect(400);
      await owner()
        .post(taskUrl())
        .send({ name: 'x', description: 'd', assigneeId: 'nope' })
        .expect(400);
    });

    it('IDOR: outsiders cannot touch tasks', async () => {
      const task = await createTask(owner(), projectId, milestoneId, {
        name: 'Secret',
      });
      await ctx.http().get(taskUrl()).expect(401);
      await outsider().get(taskUrl()).expect(403);
      await outsider().get(taskUrl(task.id)).expect(403);
      await outsider()
        .post(taskUrl())
        .send({ name: 'x', description: 'd' })
        .expect(403);
      await outsider()
        .patch(taskUrl(task.id))
        .send({ name: 'pwned' })
        .expect(403);
      await outsider()
        .patch(`${taskUrl(task.id)}/assign`)
        .send({ assigneeId: outsiderId })
        .expect(403);
      await outsider().delete(taskUrl(task.id)).expect(403);
      const intact = await owner().get(taskUrl(task.id)).expect(200);
      expect(intact.body.name).toBe('Secret');
    });

    it('IDOR: a task is only reachable through its own project and milestone', async () => {
      const task = await createTask(owner(), projectId, milestoneId);
      const siblingMilestone = (
        await createMilestone(owner(), projectId, { title: 'Sibling' })
      ).id;
      // Right project, wrong milestone.
      const wrongMilestone = `/projects/${projectId}/milestones/${siblingMilestone}/tasks/${task.id}`;
      await owner().get(wrongMilestone).expect(404);
      await owner().patch(wrongMilestone).send({ name: 'pwned' }).expect(404);
      await owner().delete(wrongMilestone).expect(404);

      // A project the caller owns, but a milestone/task from someone else's project.
      const foreignOwner = ctx.as('someone-else');
      const foreignMilestone = await createMilestone(
        foreignOwner,
        otherProjectId,
      );
      const foreignTask = await createTask(
        foreignOwner,
        otherProjectId,
        foreignMilestone.id,
      );
      const smuggled = `/projects/${projectId}/milestones/${foreignMilestone.id}/tasks`;
      await owner().get(smuggled).expect(404);
      await owner()
        .post(smuggled)
        .send({ name: 'planted', description: 'd' })
        .expect(404);
      await owner().get(`${smuggled}/${foreignTask.id}`).expect(404);
      await owner().delete(`${smuggled}/${foreignTask.id}`).expect(404);
      await foreignOwner
        .get(
          `/projects/${otherProjectId}/milestones/${foreignMilestone.id}/tasks/${foreignTask.id}`,
        )
        .expect(200);
    });
  });
});
