import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { MilestoneService } from './milestone.service';
import { mockRepo } from '../../test/helpers/unit';

const OWNER = 'owner';
const MEMBER = 'member';
const OUTSIDER = 'outsider';

function build() {
  const milestones = mockRepo();
  const projects = {
    findOne: jest.fn().mockResolvedValue({
      id: 'p1',
      ownerId: OWNER,
      memberships: [{ userId: OWNER }, { userId: MEMBER }],
    }),
  };
  const manager = { transaction: jest.fn() };
  const service = new MilestoneService(
    milestones as never,
    projects as never,
    manager as never,
  );
  return { service, milestones, projects, manager };
}

describe('MilestoneService permissions', () => {
  it.each([
    ['owner', OWNER, true],
    ['member', MEMBER, true],
    ['outsider', OUTSIDER, false],
  ])('list as %s -> allowed=%s', async (_l, userId, allowed) => {
    const { service, milestones } = build();
    milestones.find.mockResolvedValue([]);
    const result = service.findAllByProjectId('p1', userId);
    if (allowed) await expect(result).resolves.toEqual([]);
    else await expect(result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('create/update/remove all reject an outsider', async () => {
    const { service, milestones } = build();
    milestones.findOne.mockResolvedValue({ id: 'm1', projectId: 'p1' });
    await expect(
      service.create('p1', { title: 't', date: '2027-01-01' } as never, OUTSIDER),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.update('m1', { title: 'x' } as never, OUTSIDER),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove('m1', OUTSIDER)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(milestones.save).not.toHaveBeenCalled();
    expect(milestones.delete).not.toHaveBeenCalled();
  });
});

describe('MilestoneService CRUD rules', () => {
  it('creates with a parsed date and rejects an invalid one', async () => {
    const { service, milestones } = build();
    await service.create(
      'p1',
      { title: 't', date: '2027-02-03' } as never,
      MEMBER,
    );
    expect(milestones.create).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        date: new Date('2027-02-03'),
      }),
    );
    await expect(
      service.create('p1', { title: 't', date: 'nope' } as never, MEMBER),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('wraps save failures in a 500', async () => {
    const { service, milestones } = build();
    milestones.save.mockRejectedValue(new Error('x'));
    await expect(
      service.create('p1', { title: 't', date: '2027-02-03' } as never, OWNER),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('findOne scopes by the project id from the URL', async () => {
    const { service, milestones } = build();
    milestones.findOne.mockResolvedValue(null);
    await expect(
      service.findOne('m1', OWNER, [], 'other-project'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(milestones.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'm1', projectId: 'other-project' },
      }),
    );
  });

  it('update parses a new date and rejects a bad one', async () => {
    const { service, milestones } = build();
    const stored = { id: 'm1', projectId: 'p1', title: 'old', date: new Date() };
    milestones.findOne.mockResolvedValue(stored);
    await service.update('m1', { date: '2028-01-01', title: 'new' } as never, OWNER);
    expect(stored.title).toBe('new');
    expect(stored.date).toEqual(new Date('2028-01-01'));
    await expect(
      service.update('m1', { date: 'bad' } as never, OWNER),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('remove reports 404 when nothing was deleted', async () => {
    const { service, milestones } = build();
    milestones.findOne.mockResolvedValue({ id: 'm1', projectId: 'p1' });
    milestones.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove('m1', OWNER)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('MilestoneService.activateMilestone', () => {
  it('deactivates the others and activates the target in one transaction', async () => {
    const { service, milestones, manager } = build();
    const target = { id: 'm1', projectId: 'p1', active: false };
    milestones.findOne.mockResolvedValue(target);
    const tx = {
      update: jest.fn(),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
    };
    manager.transaction.mockImplementation((fn: (m: typeof tx) => unknown) =>
      Promise.resolve(fn(tx)),
    );

    const result = await service.activateMilestone('m1', 'p1', MEMBER);

    expect(tx.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ projectId: 'p1' }),
      { active: false },
    );
    expect(result.active).toBe(true);
  });

  it('refuses outsiders, 404s for a milestone of another project, 500s on tx failure', async () => {
    const { service, milestones, manager } = build();
    await expect(
      service.activateMilestone('m1', 'p1', OUTSIDER),
    ).rejects.toBeInstanceOf(ForbiddenException);

    milestones.findOne.mockResolvedValue(null);
    await expect(
      service.activateMilestone('m1', 'p1', OWNER),
    ).rejects.toBeInstanceOf(NotFoundException);

    milestones.findOne.mockResolvedValue({ id: 'm1', projectId: 'p1' });
    manager.transaction.mockRejectedValue(new Error('x'));
    await expect(
      service.activateMilestone('m1', 'p1', OWNER),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
