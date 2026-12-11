import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ApplicationService } from './application.service';
import { ApplicationStatus } from '@common/enums/application-status.enum';
import { ProjectRole } from '@common/enums/project-role.enum';
import {
  mockQueryBuilder,
  mockRepo,
  uniqueViolation,
} from '../../test/helpers/unit';

const OWNER = 'owner-id';
const APPLICANT = 'applicant-id';
const OUTSIDER = 'outsider-id';
const PROJECT = 'project-id';

function build() {
  const applications = mockRepo();
  const memberships = mockRepo();
  const projects = { findOne: jest.fn() };
  const users = { findOne: jest.fn() };
  const service = new ApplicationService(
    applications as never,
    projects as never,
    memberships as never,
    users as never,
  );
  projects.findOne.mockResolvedValue({
    id: PROJECT,
    ownerId: OWNER,
    memberships: [{ userId: OWNER, role: ProjectRole.OWNER }],
  });
  return { service, applications, memberships, projects, users };
}

/** Application as returned by findOne with relations. */
function stored(status: ApplicationStatus, extra: object = {}) {
  return {
    id: 'app-1',
    projectId: PROJECT,
    applicantId: APPLICANT,
    status,
    roleAppliedFor: 'Frontend Developer',
    project: { id: PROJECT, ownerId: OWNER },
    ...extra,
  };
}

describe('ApplicationService.create (apply)', () => {
  it('creates a PENDING application for an outsider', async () => {
    const { service, applications } = build();
    applications.findOne
      .mockResolvedValueOnce(null) // duplicate check
      .mockResolvedValueOnce(stored(ApplicationStatus.PENDING)); // reload
    applications.save.mockResolvedValue({ id: 'app-1' });

    const result = await service.create(
      PROJECT,
      { id: APPLICANT } as never,
      { roleAppliedFor: 'Frontend Developer' },
    );

    expect(applications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: PROJECT,
        applicantId: APPLICANT,
        status: ApplicationStatus.PENDING,
        roleAppliedFor: 'Frontend Developer',
      }),
    );
    expect(result.status).toBe(ApplicationStatus.PENDING);
  });

  it('rejects the project owner applying to their own project', async () => {
    const { service } = build();
    await expect(
      service.create(PROJECT, { id: OWNER } as never, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an existing member', async () => {
    const { service, projects } = build();
    projects.findOne.mockResolvedValue({
      id: PROJECT,
      ownerId: OWNER,
      memberships: [{ userId: APPLICANT }],
    });
    await expect(
      service.create(PROJECT, { id: APPLICANT } as never, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a second application with 409', async () => {
    const { service, applications } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.DECLINED));
    await expect(
      service.create(PROJECT, { id: APPLICANT } as never, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(applications.save).not.toHaveBeenCalled();
  });

  it('maps a concurrent unique violation to 409, other failures to 500', async () => {
    const { service, applications } = build();
    applications.findOne.mockResolvedValue(null);
    applications.save.mockRejectedValueOnce(
      uniqueViolation('applications_applicantId_projectId_idx'),
    );
    await expect(
      service.create(PROJECT, { id: APPLICANT } as never, {}),
    ).rejects.toBeInstanceOf(ConflictException);

    applications.save.mockRejectedValueOnce(new Error('boom'));
    await expect(
      service.create(PROJECT, { id: APPLICANT } as never, {}),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('propagates 404 for an unknown project', async () => {
    const { service, projects } = build();
    projects.findOne.mockRejectedValue(new NotFoundException());
    await expect(
      service.create(PROJECT, { id: APPLICANT } as never, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ApplicationService.inviteUser', () => {
  const invitee = { id: APPLICANT, preferredUsername: 'ann' };

  it('lets the owner invite and defaults the role to Member', async () => {
    const { service, applications, users } = build();
    users.findOne.mockResolvedValue(invitee);
    applications.findOne.mockResolvedValue(null);
    applications.save.mockResolvedValue({ id: 'app-1' });
    applications.findOneOrFail.mockResolvedValue(
      stored(ApplicationStatus.INVITED),
    );

    await service.inviteUser(PROJECT, { userId: APPLICANT } as never, OWNER);

    expect(applications.create).toHaveBeenCalledWith({
      projectId: PROJECT,
      applicantId: APPLICANT,
      status: ApplicationStatus.INVITED,
      roleAppliedFor: ProjectRole.MEMBER,
    });
  });

  it('forbids anyone but the owner', async () => {
    const { service, users } = build();
    users.findOne.mockResolvedValue(invitee);
    await expect(
      service.inviteUser(PROJECT, { userId: APPLICANT } as never, OUTSIDER),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects inviting the owner or an existing member', async () => {
    const { service, users } = build();
    users.findOne.mockResolvedValue({ id: OWNER, preferredUsername: 'o' });
    await expect(
      service.inviteUser(PROJECT, { userId: OWNER } as never, OWNER),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a duplicate invitation with 409', async () => {
    const { service, users, applications } = build();
    users.findOne.mockResolvedValue(invitee);
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.PENDING));
    await expect(
      service.inviteUser(PROJECT, { userId: APPLICANT } as never, OWNER),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps a concurrent unique violation to 409', async () => {
    const { service, users, applications } = build();
    users.findOne.mockResolvedValue(invitee);
    applications.findOne.mockResolvedValue(null);
    applications.save.mockRejectedValue(
      uniqueViolation('applications_applicantId_projectId_idx'),
    );
    await expect(
      service.inviteUser(PROJECT, { userId: APPLICANT } as never, OWNER),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('ApplicationService.findOne visibility', () => {
  it.each([
    [ApplicationStatus.PENDING, APPLICANT, true],
    [ApplicationStatus.INVITED, APPLICANT, true],
    [ApplicationStatus.ACCEPTED, APPLICANT, true],
    [ApplicationStatus.DECLINED, APPLICANT, true],
    [ApplicationStatus.PENDING, OWNER, true],
    [ApplicationStatus.INVITED, OWNER, false],
    [ApplicationStatus.ACCEPTED, OWNER, false],
    [ApplicationStatus.PENDING, OUTSIDER, false],
    [ApplicationStatus.INVITED, OUTSIDER, false],
  ])('status %s viewed by %s -> %s', async (status, viewer, allowed) => {
    const { service, applications } = build();
    applications.findOne.mockResolvedValue(stored(status));
    const result = service.findOne('app-1', viewer);
    if (allowed) await expect(result).resolves.toBeDefined();
    else await expect(result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('404s for an unknown application', async () => {
    const { service, applications } = build();
    applications.findOne.mockResolvedValue(null);
    await expect(service.findOne('x', OWNER)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('ApplicationService.updateStatus', () => {
  const accept = { status: ApplicationStatus.ACCEPTED } as never;
  const decline = { status: ApplicationStatus.DECLINED } as never;

  it('owner accepts a pending application and the applicant becomes a Member', async () => {
    const { service, applications, memberships } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.PENDING));
    memberships.findOne.mockResolvedValue(null);

    const result = await service.updateStatus('app-1', accept, OWNER);

    expect(result.status).toBe(ApplicationStatus.ACCEPTED);
    expect(memberships.create).toHaveBeenCalledWith({
      project: { id: PROJECT },
      user: { id: APPLICANT },
      role: ProjectRole.MEMBER,
    });
    expect(memberships.save).toHaveBeenCalled();
  });

  it('keeps the Mentor role when a mentor application is accepted', async () => {
    const { service, applications, memberships } = build();
    applications.findOne.mockResolvedValue(
      stored(ApplicationStatus.INVITED, { roleAppliedFor: ProjectRole.MENTOR }),
    );
    memberships.findOne.mockResolvedValue(null);
    await service.updateStatus('app-1', accept, APPLICANT);
    expect(memberships.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: ProjectRole.MENTOR }),
    );
  });

  it('never creates an Owner membership, whatever role was requested', async () => {
    const { service, applications, memberships } = build();
    applications.findOne.mockResolvedValue(
      stored(ApplicationStatus.PENDING, { roleAppliedFor: ProjectRole.OWNER }),
    );
    memberships.findOne.mockResolvedValue(null);
    await service.updateStatus('app-1', accept, OWNER);
    expect(memberships.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: ProjectRole.MEMBER }),
    );
  });

  it('declining adds no membership', async () => {
    const { service, applications, memberships } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.PENDING));
    const result = await service.updateStatus('app-1', decline, OWNER);
    expect(result.status).toBe(ApplicationStatus.DECLINED);
    expect(memberships.save).not.toHaveBeenCalled();
  });

  it('the applicant cannot accept their own pending application', async () => {
    const { service, applications, memberships } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.PENDING));
    await expect(
      service.updateStatus('app-1', accept, APPLICANT),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(memberships.save).not.toHaveBeenCalled();
  });

  it('the owner cannot answer an invitation on the invitee’s behalf', async () => {
    const { service, applications } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.INVITED));
    await expect(
      service.updateStatus('app-1', accept, OWNER),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('an outsider cannot touch an application', async () => {
    const { service, applications } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.PENDING));
    await expect(
      service.updateStatus('app-1', accept, OUTSIDER),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a decided application cannot be decided again', async () => {
    const { service, applications } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.ACCEPTED));
    await expect(
      service.updateStatus('app-1', decline, APPLICANT),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not duplicate an existing membership', async () => {
    const { service, applications, memberships } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.PENDING));
    memberships.findOne.mockResolvedValue({ id: 'm1' });
    await service.updateStatus('app-1', accept, OWNER);
    expect(memberships.save).not.toHaveBeenCalled();
  });

  it('tolerates a concurrent membership insert but surfaces other failures', async () => {
    const { service, applications, memberships } = build();
    applications.findOne.mockResolvedValue(stored(ApplicationStatus.PENDING));
    memberships.findOne.mockResolvedValue(null);
    memberships.save.mockRejectedValueOnce({ code: '23505' });
    await expect(
      service.updateStatus('app-1', accept, OWNER),
    ).resolves.toBeDefined();

    applications.findOne.mockResolvedValue(stored(ApplicationStatus.PENDING));
    memberships.save.mockRejectedValueOnce(new Error('db down'));
    await expect(
      service.updateStatus('app-1', accept, OWNER),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});

describe('ApplicationService.findAll', () => {
  const me = { id: APPLICANT } as never;

  it('requires a filter', async () => {
    const { service, applications } = build();
    applications.createQueryBuilder.mockReturnValue(mockQueryBuilder());
    await expect(service.findAll({}, me)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('"sent" restricts to my pending applications', async () => {
    const { service, applications } = build();
    const qb = mockQueryBuilder([[{ id: 'a' }], 1]);
    applications.createQueryBuilder.mockReturnValue(qb);
    const result = await service.findAll({ filter: 'sent' } as never, me);
    expect(result).toEqual({ applications: [{ id: 'a' }], total: 1 });
    expect(qb.wheres.join(' ')).toContain('app.applicantId = :userId');
    expect(qb.wheres.join(' ')).toContain('app.status = :statusPending');
  });

  it('"received" covers invitations to me and pending applications to my projects', async () => {
    const { service, applications } = build();
    const qb = mockQueryBuilder();
    applications.createQueryBuilder.mockReturnValue(qb);
    await service.findAll({ filter: 'received' } as never, me);
    expect(qb.wheres[0]).toContain('project.ownerId = :userId');
    expect(qb.wheres[0]).toContain('app.applicantId = :userId');
  });

  it('refuses to list another user’s applications', async () => {
    const { service, applications } = build();
    applications.createQueryBuilder.mockReturnValue(mockQueryBuilder());
    await expect(
      service.findAll({ applicantId: 'someone-else' } as never, me),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('applicantId=me defaults to pending and invited', async () => {
    const { service, applications } = build();
    const qb = mockQueryBuilder();
    applications.createQueryBuilder.mockReturnValue(qb);
    await service.findAll({ applicantId: 'me' } as never, me);
    expect(qb.wheres.join(' ')).toContain('app.status IN');
  });

  it('projectId alone only shows pending applications on projects I own', async () => {
    const { service, applications } = build();
    const qb = mockQueryBuilder();
    applications.createQueryBuilder.mockReturnValue(qb);
    await service.findAll({ projectId: PROJECT } as never, me);
    expect(qb.wheres.join(' ')).toContain('project.ownerId = :userId');
  });

  it('wraps query failures in a 500', async () => {
    const { service, applications } = build();
    const qb = mockQueryBuilder();
    qb.getManyAndCount.mockRejectedValue(new Error('x'));
    applications.createQueryBuilder.mockReturnValue(qb);
    await expect(
      service.findAll({ filter: 'sent' } as never, me),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
