import { startApp, TestContext } from './helpers/app';
import { createProject, randomUuid } from './helpers/fixtures';

describe('Applications and invitations', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(() => ctx.close());

  const owner = () => ctx.as('owen');
  const applicant = () => ctx.as('anna');
  const outsider = () => ctx.as('oscar');

  it('apply -> owner sees it -> accept -> applicant becomes a member', async () => {
    const project = await createProject(owner());
    const applicantId = await applicant().id();

    const applied = await applicant()
      .post(`/applications/apply/${project.id}`)
      .send({ roleAppliedFor: 'Frontend Developer', message: 'hi' })
      .expect(201);
    expect(applied.body).toMatchObject({
      status: 'Pending',
      applicantId,
      projectId: project.id,
      roleAppliedFor: 'Frontend Developer',
    });

    const received = await owner()
      .get('/applications?filter=received')
      .expect(200);
    expect(received.body.total).toBe(1);
    const sent = await applicant().get('/applications?filter=sent').expect(200);
    expect(sent.body.applications.map((a: any) => a.id)).toEqual([
      applied.body.id,
    ]);
    const byProject = await owner()
      .get(`/applications?projectId=${project.id}`)
      .expect(200);
    expect(byProject.body.total).toBe(1);

    const decided = await owner()
      .patch(`/applications/${applied.body.id}/status`)
      .send({ status: 'Accepted' })
      .expect(200);
    expect(decided.body.status).toBe('Accepted');

    const read = await ctx.http().get(`/projects/${project.id}`).expect(200);
    expect(read.body.members.map((m: any) => [m.userId, m.role])).toEqual(
      expect.arrayContaining([[applicantId, 'Member']]),
    );
    // Decided applications drop out of the owner's inbox and cannot be decided again.
    const after = await owner()
      .get('/applications?filter=received')
      .expect(200);
    expect(after.body.total).toBe(0);
    await applicant()
      .patch(`/applications/${applied.body.id}/status`)
      .send({ status: 'Declined' })
      .expect(400);
  });

  it('decline leaves the applicant out and blocks re-applying', async () => {
    const project = await createProject(owner());
    const applied = await applicant()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(201);
    await owner()
      .patch(`/applications/${applied.body.id}/status`)
      .send({ status: 'Declined' })
      .expect(200);
    const read = await ctx.http().get(`/projects/${project.id}`).expect(200);
    expect(read.body.members).toHaveLength(1);
    await applicant()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(409);
  });

  it('rejects duplicate applications, owner self-application, unknown projects', async () => {
    const project = await createProject(owner());
    await owner()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(400);
    await applicant()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(201);
    await applicant()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(409);
    await applicant()
      .post(`/applications/apply/${randomUuid}`)
      .send({})
      .expect(404);
    await applicant()
      .post('/applications/apply/not-a-uuid')
      .send({})
      .expect(400);
    await ctx
      .http()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(401);
  });

  it('validates the status payload', async () => {
    const project = await createProject(owner());
    const applied = await applicant()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(201);
    for (const status of ['Pending', 'Invited', 'nonsense', undefined]) {
      await owner()
        .patch(`/applications/${applied.body.id}/status`)
        .send({ status })
        .expect(400);
    }
  });

  it('the applicant cannot approve their own application; outsiders see nothing', async () => {
    const project = await createProject(owner());
    const applied = await applicant()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(201);
    const url = `/applications/${applied.body.id}`;
    await applicant()
      .patch(`${url}/status`)
      .send({ status: 'Accepted' })
      .expect(403);
    await outsider().get(url).expect(403);
    await outsider()
      .patch(`${url}/status`)
      .send({ status: 'Accepted' })
      .expect(403);
    await owner().get(url).expect(200);
    await applicant().get(url).expect(200);
    await ctx.http().get(url).expect(401);
    await owner().get(`/applications/${randomUuid}`).expect(404);
  });

  it('listings require a filter and cannot be pointed at someone else', async () => {
    await applicant().get('/applications').expect(400);
    const ownerId = await owner().id();
    await applicant().get(`/applications?applicantId=${ownerId}`).expect(403);
    await applicant().get('/applications?applicantId=me').expect(200);
    // A project filter only returns applications for projects the caller owns.
    const project = await createProject(owner());
    await applicant()
      .post(`/applications/apply/${project.id}`)
      .send({})
      .expect(201);
    const snoop = await outsider()
      .get(`/applications?projectId=${project.id}`)
      .expect(200);
    expect(snoop.body.total).toBe(0);
  });

  describe('invitations', () => {
    it('invite -> invitee sees it -> accept -> becomes a member', async () => {
      const project = await createProject(owner());
      const inviteeId = await applicant().id();
      const invited = await owner()
        .post(`/projects/${project.id}/invite`)
        .send({ userId: inviteeId, role: 'Mentor' })
        .expect(201);
      expect(invited.body.status).toBe('Invited');

      const inbox = await applicant()
        .get('/applications?filter=received')
        .expect(200);
      expect(inbox.body.applications.map((a: any) => a.id)).toContain(
        invited.body.id,
      );

      await owner()
        .patch(`/applications/${invited.body.id}/status`)
        .send({ status: 'Accepted' })
        .expect(403);
      await outsider()
        .patch(`/applications/${invited.body.id}/status`)
        .send({ status: 'Accepted' })
        .expect(403);
      await applicant()
        .patch(`/applications/${invited.body.id}/status`)
        .send({ status: 'Accepted' })
        .expect(200);

      const read = await ctx.http().get(`/projects/${project.id}`).expect(200);
      const membership = read.body.members.find(
        (m: any) => m.userId === inviteeId,
      );
      expect(membership.role).toBe('Mentor');
    });

    it('invitee can decline; a duplicate invite or inviting a member fails', async () => {
      const project = await createProject(owner());
      const inviteeId = await applicant().id();
      const invited = await owner()
        .post(`/projects/${project.id}/invite`)
        .send({ userId: inviteeId })
        .expect(201);
      await owner()
        .post(`/projects/${project.id}/invite`)
        .send({ userId: inviteeId })
        .expect(409);
      await applicant()
        .patch(`/applications/${invited.body.id}/status`)
        .send({ status: 'Declined' })
        .expect(200);
      await owner()
        .post(`/projects/${project.id}/invite`)
        .send({ userId: await owner().id() })
        .expect(400);
      await owner()
        .post(`/projects/${project.id}/invite`)
        .send({ userId: randomUuid })
        .expect(404);
      await owner()
        .post(`/projects/${project.id}/invite`)
        .send({ userId: 'x' })
        .expect(400);
    });

    it('an invitation is invisible to the owner who is not the invitee’s inbox owner', async () => {
      const project = await createProject(owner());
      const invited = await owner()
        .post(`/projects/${project.id}/invite`)
        .send({ userId: await applicant().id() })
        .expect(201);
      await outsider().get(`/applications/${invited.body.id}`).expect(403);
    });
  });
});
