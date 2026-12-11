import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ProjectService } from './project.service';
import { ProjectRole } from '@common/enums/project-role.enum';
import {
  mockQueryBuilder,
  mockRepo,
  uniqueViolation,
} from '../../test/helpers/unit';

const OWNER = 'owner';
const MEMBER = 'member';
const OUTSIDER = 'outsider';

function build() {
  const projects = mockRepo();
  const memberships = mockRepo();
  const milestones = mockRepo();
  const users = { findOne: jest.fn() };
  const service = new ProjectService(
    projects as never,
    memberships as never,
    milestones as never,
    users as never,
  );
  return { service, projects, memberships, milestones, users };
}

function project(extra: object = {}) {
  return {
    id: 'p1',
    ownerId: OWNER,
    memberships: [
      { id: 'm-o', userId: OWNER, role: ProjectRole.OWNER },
      { id: 'm-m', userId: MEMBER, role: ProjectRole.MEMBER },
    ],
    ...extra,
  };
}

describe('ProjectService.createProject', () => {
  it('saves the project with an Owner membership for the creator', async () => {
    const { service, projects } = build();
    projects.save.mockResolvedValue({ id: 'p1' });
    projects.findOne.mockResolvedValue(project());

    await service.createProject(
      { title: 'T', description: 'D' } as never,
      { id: OWNER } as never,
    );

    const saved = projects.save.mock.calls[0][0] as any;
    expect(saved.ownerId).toBe(OWNER);
    expect(saved.memberships).toHaveLength(1);
    expect(saved.memberships[0]).toMatchObject({
      userId: OWNER,
      role: ProjectRole.OWNER,
    });
    expect(saved.requiredSkills).toEqual([]);
    expect(saved.tags).toEqual([]);
  });

  it('turns milestone inputs into milestones and rejects bad dates', async () => {
    const { service, projects, milestones } = build();
    projects.save.mockResolvedValue({ id: 'p1' });
    projects.findOne.mockResolvedValue(project());
    await service.createProject(
      {
        title: 'T',
        description: 'D',
        milestones: [{ title: 'M1', date: '2027-01-01' }],
      } as never,
      { id: OWNER } as never,
    );
    expect(milestones.create).toHaveBeenCalledWith({
      title: 'M1',
      date: new Date('2027-01-01'),
    });

    await expect(
      service.createProject(
        {
          title: 'T',
          description: 'D',
          milestones: [{ title: 'bad', date: 'not-a-date' }],
        } as never,
        { id: OWNER } as never,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('wraps persistence errors in a 500', async () => {
    const { service, projects } = build();
    projects.save.mockRejectedValue(new Error('x'));
    await expect(
      service.createProject(
        { title: 'T', description: 'D' } as never,
        { id: OWNER } as never,
      ),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});

describe('ProjectService.findOne', () => {
  it('404s when missing', async () => {
    const { service, projects } = build();
    projects.findOne.mockResolvedValue(null);
    await expect(service.findOne('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('sorts milestones by date and tasks by creation time', async () => {
    const { service, projects } = build();
    const d = (s: string) => new Date(s);
    projects.findOne.mockResolvedValue({
      id: 'p1',
      milestones: [
        {
          id: 'late',
          date: d('2027-03-01'),
          tasks: [
            { id: 't2', createdAt: d('2027-01-02') },
            { id: 't1', createdAt: d('2027-01-01') },
          ],
        },
        { id: 'early', date: d('2027-01-01'), tasks: [] },
      ],
    });
    const result = await service.findOne('p1');
    expect(result.milestones.map((m) => m.id)).toEqual(['early', 'late']);
    expect(result.milestones[1].tasks.map((t) => t.id)).toEqual(['t1', 't2']);
  });
});

describe('ProjectService.findAll', () => {
  it('applies each filter it is given', async () => {
    const { service, projects } = build();
    const qb = mockQueryBuilder([[{ id: 'p' }], 1]);
    projects.createQueryBuilder.mockReturnValue(qb);
    const result = await service.findAll({
      search: 'x',
      ownerId: 'o',
      memberId: 'm',
      skill: 'React',
      tag: 'web',
      mentorRequest: 'Yes',
    } as never);
    expect(result.total).toBe(1);
    expect(qb.wheres).toHaveLength(6);
  });

  it('applies none when none are given', async () => {
    const { service, projects } = build();
    const qb = mockQueryBuilder();
    projects.createQueryBuilder.mockReturnValue(qb);
    await service.findAll({});
    expect(qb.wheres).toHaveLength(0);
    expect(qb.skip).toHaveBeenCalledWith(0);
    expect(qb.take).toHaveBeenCalledWith(10);
  });

  it('wraps failures in a 500', async () => {
    const { service, projects } = build();
    const qb = mockQueryBuilder();
    qb.getManyAndCount.mockRejectedValue(new Error('x'));
    projects.createQueryBuilder.mockReturnValue(qb);
    await expect(service.findAll({})).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });
});

describe('ProjectService update/delete permissions', () => {
  it.each([
    ['owner', OWNER, true],
    ['member', MEMBER, false],
    ['outsider', OUTSIDER, false],
  ])('update as %s -> allowed=%s', async (_label, userId, allowed) => {
    const { service, projects } = build();
    projects.findOne.mockResolvedValue(project());
    projects.save.mockResolvedValue({ id: 'p1' });
    const result = service.updateProject('p1', { title: 'New' } as never, userId);
    if (allowed) await expect(result).resolves.toBeDefined();
    else await expect(result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('replaces array fields wholesale and assigns the rest', async () => {
    const { service, projects } = build();
    const existing = project({ requiredSkills: ['a'], tags: ['t'], title: 'old' });
    projects.findOne.mockResolvedValue(existing);
    projects.save.mockImplementation((p) => Promise.resolve(p));
    await service.updateProject(
      'p1',
      { requiredSkills: ['b', 'c'], title: 'new' } as never,
      OWNER,
    );
    expect(existing).toMatchObject({
      requiredSkills: ['b', 'c'],
      tags: ['t'],
      title: 'new',
    });
  });

  it.each([
    ['owner', OWNER, true],
    ['member', MEMBER, false],
    ['outsider', OUTSIDER, false],
  ])('delete as %s -> allowed=%s', async (_label, userId, allowed) => {
    const { service, projects } = build();
    projects.findOne.mockResolvedValue(project());
    const result = service.deleteProject('p1', userId);
    if (allowed) {
      await expect(result).resolves.toBeUndefined();
      expect(projects.delete).toHaveBeenCalledWith('p1');
    } else {
      await expect(result).rejects.toBeInstanceOf(ForbiddenException);
      expect(projects.delete).not.toHaveBeenCalled();
    }
  });

  it('reports 404 when the delete affected nothing', async () => {
    const { service, projects } = build();
    projects.findOne.mockResolvedValue(project());
    projects.delete.mockResolvedValue({ affected: 0 });
    await expect(service.deleteProject('p1', OWNER)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('ProjectService.addMember', () => {
  const dto = { userId: 'new-user', role: ProjectRole.MEMBER } as never;

  it('only the owner may add members', async () => {
    const { service, projects } = build();
    projects.findOne.mockResolvedValue(project());
    for (const caller of [MEMBER, OUTSIDER]) {
      await expect(service.addMember('p1', dto, caller)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    }
  });

  it('adds a new member and attaches the user to the result', async () => {
    const { service, projects, memberships, users } = build();
    projects.findOne.mockResolvedValue(project());
    users.findOne.mockResolvedValue({ id: 'new-user', firstName: 'N' });
    memberships.findOne.mockResolvedValue(null);
    const result = await service.addMember('p1', dto, OWNER);
    expect(result.user).toMatchObject({ id: 'new-user' });
    expect(memberships.save).toHaveBeenCalled();
  });

  it('rejects an existing member and a second Owner', async () => {
    const { service, projects, memberships, users } = build();
    projects.findOne.mockResolvedValue(project());
    users.findOne.mockResolvedValue({ id: 'new-user', firstName: 'N' });
    memberships.findOne.mockResolvedValue({ id: 'x' });
    await expect(service.addMember('p1', dto, OWNER)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    memberships.findOne.mockResolvedValue(null);
    await expect(
      service.addMember(
        'p1',
        { userId: 'new-user', role: ProjectRole.OWNER } as never,
        OWNER,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps a race on the unique index to 400 and other errors to 500', async () => {
    const { service, projects, memberships, users } = build();
    projects.findOne.mockResolvedValue(project());
    users.findOne.mockResolvedValue({ id: 'new-user', firstName: 'N' });
    memberships.findOne.mockResolvedValue(null);
    memberships.save.mockRejectedValueOnce(uniqueViolation('idx'));
    await expect(service.addMember('p1', dto, OWNER)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    memberships.save.mockRejectedValueOnce(new Error('x'));
    await expect(service.addMember('p1', dto, OWNER)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });
});

describe('ProjectService.updateMemberRole', () => {
  it('only the owner may change roles', async () => {
    const { service, projects } = build();
    projects.findOne.mockResolvedValue(project());
    await expect(
      service.updateMemberRole(
        'p1',
        MEMBER,
        { role: ProjectRole.MENTOR } as never,
        MEMBER,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('changes a member to Mentor', async () => {
    const { service, projects, memberships } = build();
    projects.findOne.mockResolvedValue(project());
    const membership = { userId: MEMBER, role: ProjectRole.MEMBER };
    memberships.findOne.mockResolvedValue(membership);
    await service.updateMemberRole(
      'p1',
      MEMBER,
      { role: ProjectRole.MENTOR } as never,
      OWNER,
    );
    expect(membership.role).toBe(ProjectRole.MENTOR);
  });

  it('404s for a non-member', async () => {
    const { service, projects, memberships } = build();
    projects.findOne.mockResolvedValue(project());
    memberships.findOne.mockResolvedValue(null);
    await expect(
      service.updateMemberRole(
        'p1',
        OUTSIDER,
        { role: ProjectRole.MENTOR } as never,
        OWNER,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('cannot demote the only owner or promote someone to Owner', async () => {
    const { service, projects, memberships } = build();
    projects.findOne.mockResolvedValue(project());
    memberships.findOne.mockResolvedValue({
      userId: OWNER,
      role: ProjectRole.OWNER,
    });
    await expect(
      service.updateMemberRole(
        'p1',
        OWNER,
        { role: ProjectRole.MEMBER } as never,
        OWNER,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    memberships.findOne.mockResolvedValue({
      userId: MEMBER,
      role: ProjectRole.MEMBER,
    });
    await expect(
      service.updateMemberRole(
        'p1',
        MEMBER,
        { role: ProjectRole.OWNER } as never,
        OWNER,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('ProjectService.removeMember', () => {
  it('the owner can remove a member', async () => {
    const { service, projects, memberships } = build();
    projects.findOne.mockResolvedValue(project());
    memberships.findOne.mockResolvedValue({ id: 'm-m', userId: MEMBER });
    await service.removeMember('p1', MEMBER, OWNER);
    expect(memberships.delete).toHaveBeenCalledWith({ id: 'm-m' });
  });

  it('a member can leave but cannot remove another member', async () => {
    const { service, projects, memberships } = build();
    projects.findOne.mockResolvedValue(project());
    memberships.findOne.mockResolvedValue({ id: 'm-m', userId: MEMBER });
    await expect(
      service.removeMember('p1', MEMBER, MEMBER),
    ).resolves.toBeUndefined();
    await expect(
      service.removeMember('p1', OWNER, MEMBER),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('an outsider cannot remove anyone', async () => {
    const { service, projects } = build();
    projects.findOne.mockResolvedValue(project());
    await expect(
      service.removeMember('p1', MEMBER, OUTSIDER),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the only owner cannot remove themselves', async () => {
    const { service, projects, memberships } = build();
    projects.findOne.mockResolvedValue(project());
    memberships.findOne.mockResolvedValue({
      id: 'm-o',
      userId: OWNER,
      role: ProjectRole.OWNER,
    });
    await expect(
      service.removeMember('p1', OWNER, OWNER),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(memberships.delete).not.toHaveBeenCalled();
  });

  it('404s when the membership does not exist', async () => {
    const { service, projects, memberships } = build();
    projects.findOne.mockResolvedValue(project());
    memberships.findOne.mockResolvedValue(null);
    await expect(
      service.removeMember('p1', 'ghost', OWNER),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ProjectService mappers', () => {
  it('maps a full project, tolerating missing relations', () => {
    const { service } = build();
    const now = new Date('2027-01-01T00:00:00Z');
    const dto = service.mapProjectToDto({
      id: 'p1',
      title: 'T',
      description: 'D',
      requiredSkills: ['a'],
      tags: [],
      startDate: now,
      owner: {
        id: OWNER,
        email: 'o@x.dev',
        firstName: 'O',
        lastName: 'W',
        profile: { avatarUrl: 'u', bio: 'b' },
      },
      memberships: [
        {
          id: 'm',
          projectId: 'p1',
          userId: MEMBER,
          role: ProjectRole.MEMBER,
          user: { id: MEMBER },
        },
      ],
      milestones: [
        {
          id: 'ms',
          projectId: 'p1',
          title: 'M',
          date: now,
          active: true,
          tasks: [{ id: 't', name: 'task', assignee: { id: MEMBER } }],
        },
      ],
    } as never);
    expect(dto.owner.avatarUrl).toBe('u');
    expect(dto.members[0].user.id).toBe(MEMBER);
    expect(dto.milestones?.[0].tasks?.[0].assignee?.id).toBe(MEMBER);
    expect(dto.startDate).toBe(now.toISOString());

    const bare = service.mapProjectToDto({ id: 'p2' } as never);
    expect(bare.members).toEqual([]);
    expect(bare.milestones).toEqual([]);
  });
});
