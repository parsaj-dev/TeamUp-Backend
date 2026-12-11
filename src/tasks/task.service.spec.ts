import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { TaskService } from './task.service';
import { mockRepo } from '../../test/helpers/unit';

const USER = 'user';
const MEMBER = 'member';
const STRANGER = 'stranger';

function build() {
  const tasks = mockRepo();
  const milestones = {
    findOne: jest.fn().mockResolvedValue({ id: 'ms1', projectId: 'p1' }),
  };
  const users = {
    findOne: jest.fn((id: string) =>
      Promise.resolve({ id, firstName: id.toUpperCase() }),
    ),
  };
  const projects = {
    findOne: jest.fn().mockResolvedValue({
      id: 'p1',
      memberships: [{ userId: USER }, { userId: MEMBER }],
    }),
  };
  const service = new TaskService(
    tasks as never,
    milestones as never,
    users as never,
    projects as never,
  );
  return { service, tasks, milestones, users, projects };
}

const storedTask = (extra: object = {}) => ({
  id: 't1',
  milestoneId: 'ms1',
  assigneeId: null,
  milestone: { projectId: 'p1' },
  ...extra,
});

describe('TaskService.create', () => {
  it('checks access through the milestone, scoped to the URL project', async () => {
    const { service, milestones } = build();
    await service.create('ms1', { name: 'n' } as never, USER, 'p1');
    expect(milestones.findOne).toHaveBeenCalledWith('ms1', USER, [], 'p1');
  });

  it('creates unassigned by default', async () => {
    const { service, tasks } = build();
    await service.create('ms1', { name: 'n' } as never, USER);
    expect(tasks.create).toHaveBeenCalledWith(
      expect.objectContaining({ milestoneId: 'ms1', assigneeId: null }),
    );
  });

  it('assigns to a project member', async () => {
    const { service } = build();
    const task = await service.create(
      'ms1',
      { name: 'n', assigneeId: MEMBER } as never,
      USER,
    );
    expect(task.assigneeId).toBe(MEMBER);
    expect(task.assignee).toMatchObject({ id: MEMBER });
  });

  it('refuses to assign to someone outside the project', async () => {
    const { service, tasks } = build();
    await expect(
      service.create('ms1', { name: 'n', assigneeId: STRANGER } as never, USER),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tasks.save).not.toHaveBeenCalled();
  });

  it('does not create when the milestone check fails', async () => {
    const { service, milestones, tasks } = build();
    milestones.findOne.mockRejectedValue(new NotFoundException());
    await expect(
      service.create('ms1', { name: 'n' } as never, USER),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tasks.save).not.toHaveBeenCalled();
  });

  it('wraps save failures in a 500', async () => {
    const { service, tasks } = build();
    tasks.save.mockRejectedValue(new Error('x'));
    await expect(
      service.create('ms1', { name: 'n' } as never, USER),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});

describe('TaskService.findOne / list scoping', () => {
  it('scopes the lookup to the milestone in the URL', async () => {
    const { service, tasks } = build();
    tasks.findOne.mockResolvedValue(null);
    await expect(
      service.findOne('t1', USER, [], { projectId: 'p1', milestoneId: 'other' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tasks.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 't1', milestoneId: 'other' } }),
    );
  });

  it('lists tasks only after the permission check passes', async () => {
    const { service, tasks, milestones } = build();
    tasks.find.mockResolvedValue([{ id: 't1' }]);
    await expect(service.findAllByMilestoneId('ms1', USER)).resolves.toHaveLength(1);
    milestones.findOne.mockRejectedValue(new Error('forbidden'));
    await expect(service.findAllByMilestoneId('ms1', USER)).rejects.toThrow();
  });
});

describe('TaskService.update / assign', () => {
  it('updates plain fields without touching assignment', async () => {
    const { service, tasks, users } = build();
    const stored = storedTask({ name: 'old' }) as any;
    tasks.findOne.mockResolvedValue(stored);
    await service.update('t1', { name: 'new' } as never, USER);
    expect(stored.name).toBe('new');
    expect(users.findOne).not.toHaveBeenCalled();
  });

  it('assigns to a member and unassigns with null', async () => {
    const { service, tasks } = build();
    const stored = storedTask();
    tasks.findOne.mockResolvedValue(stored);
    await service.assign('t1', { assigneeId: MEMBER } as never, USER);
    expect(stored.assigneeId).toBe(MEMBER);
    await service.update('t1', { assigneeId: null } as never, USER);
    expect(stored.assigneeId).toBeNull();
  });

  it('rejects assigning a non-member and an unknown user', async () => {
    const { service, tasks, users } = build();
    tasks.findOne.mockResolvedValue(storedTask());
    await expect(
      service.assign('t1', { assigneeId: STRANGER } as never, USER),
    ).rejects.toBeInstanceOf(BadRequestException);

    users.findOne.mockRejectedValue(new NotFoundException());
    await expect(
      service.assign('t1', { assigneeId: 'ghost' } as never, USER),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('wraps save failures in a 500', async () => {
    const { service, tasks } = build();
    tasks.findOne.mockResolvedValue(storedTask());
    tasks.save.mockRejectedValue(new Error('x'));
    await expect(
      service.update('t1', { name: 'n' } as never, USER),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});

describe('TaskService.remove', () => {
  it('deletes after the permission check', async () => {
    const { service, tasks } = build();
    tasks.findOne.mockResolvedValue(storedTask());
    await service.remove('t1', USER);
    expect(tasks.delete).toHaveBeenCalledWith('t1');
  });

  it('404s when the delete affected nothing', async () => {
    const { service, tasks } = build();
    tasks.findOne.mockResolvedValue(storedTask());
    tasks.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove('t1', USER)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
