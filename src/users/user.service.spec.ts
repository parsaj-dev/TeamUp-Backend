import {
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { UserService } from './user.service';
import { mockRepo, uniqueViolation } from '../../test/helpers/unit';

const claims = {
  cognitoSub: 'new-sub',
  email: 'ann@example.com',
  firstName: 'Ann',
  lastName: 'Lee',
  preferredUsername: 'ann',
};

function build() {
  const users = mockRepo();
  const profiles = { mapProfileToDto: jest.fn((p) => ({ id: p.id })) };
  const service = new UserService(users as never, profiles as never);
  return { service, users, profiles };
}

describe('UserService.createOrUpdateFromCognito', () => {
  it('creates a user with an empty profile on first sight', async () => {
    const { service, users } = build();
    users.findOne.mockResolvedValue(null);
    const user = await service.createOrUpdateFromCognito(claims, true);
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({ ...claims, profile: expect.anything() }),
    );
    expect(user.email).toBe('ann@example.com');
  });

  it('updates an existing user found by sub', async () => {
    const { service, users } = build();
    const existing = {
      id: 'u1',
      cognitoSub: 'new-sub',
      email: 'old@example.com',
      firstName: 'Old',
    };
    users.findOne.mockResolvedValueOnce(existing);
    const user = await service.createOrUpdateFromCognito(claims, false);
    expect(user).toBe(existing);
    expect(existing).toMatchObject({
      email: 'ann@example.com',
      firstName: 'Ann',
    });
    expect(users.create).not.toHaveBeenCalled();
  });

  it('stale-sub reconcile: adopts the new sub for a verified email', async () => {
    const { service, users } = build();
    const stale = { id: 'u1', cognitoSub: 'old-sub', email: claims.email };
    users.findOne
      .mockResolvedValueOnce(null) // by new sub
      .mockResolvedValueOnce(stale); // by email
    const user = await service.createOrUpdateFromCognito(claims, true);
    expect(user.id).toBe('u1');
    expect(user.cognitoSub).toBe('new-sub');
    expect(users.findOne).toHaveBeenNthCalledWith(2, {
      where: { email: claims.email },
      relations: [],
    });
    expect(users.create).not.toHaveBeenCalled();
  });

  it('never reconciles by email when the email is unverified', async () => {
    const { service, users } = build();
    users.findOne.mockResolvedValue(null);
    await service.createOrUpdateFromCognito(claims, false);
    expect(users.findOne).toHaveBeenCalledTimes(1);
    expect(users.create).toHaveBeenCalled();
  });

  it('maps unique violations to 409 and anything else to 500', async () => {
    const { service, users } = build();
    users.findOne.mockResolvedValue(null);
    users.save.mockRejectedValueOnce(uniqueViolation('users_email_key'));
    await expect(
      service.createOrUpdateFromCognito(claims, false),
    ).rejects.toThrow(/Email/);
    users.save.mockRejectedValueOnce(uniqueViolation('users_cognitoSub_key'));
    await expect(
      service.createOrUpdateFromCognito(claims, false),
    ).rejects.toThrow(/Cognito Sub/);
    users.save.mockRejectedValueOnce(uniqueViolation('something_else'));
    await expect(
      service.createOrUpdateFromCognito(claims, false),
    ).rejects.toBeInstanceOf(ConflictException);
    users.save.mockRejectedValueOnce(new Error('db'));
    await expect(
      service.createOrUpdateFromCognito(claims, false),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});

describe('UserService lookups and updates', () => {
  it('findOne 404s for an unknown id', async () => {
    const { service, users } = build();
    users.findOne.mockResolvedValue(null);
    await expect(service.findOne('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('findAllSimplified exposes only the public fields', async () => {
    const { service, users } = build();
    users.find.mockResolvedValue([
      {
        id: 'u1',
        firstName: 'A',
        lastName: 'B',
        preferredUsername: 'ab',
        email: 'secret@example.com',
        cognitoSub: 'sub',
      },
    ]);
    const [row] = await service.findAllSimplified();
    expect(row).toEqual({
      id: 'u1',
      firstName: 'A',
      lastName: 'B',
      preferredUsername: 'ab',
    });
  });

  it('findOneMapped includes the profile only when asked and present', async () => {
    const { service, users } = build();
    users.findOne.mockResolvedValue({ id: 'u1', profile: { id: 'pr' } });
    expect((await service.findOneMapped('u1', true)).profile).toEqual({
      id: 'pr',
    });
    expect((await service.findOneMapped('u1', false)).profile).toBeUndefined();
    users.findOne.mockResolvedValue({ id: 'u1', profile: null });
    expect((await service.findOneMapped('u1', true)).profile).toBeUndefined();
  });

  it('findOneMapped returns email and sub only when includePrivate is set', async () => {
    const { service, users } = build();
    users.findOne.mockResolvedValue({
      id: 'u1',
      email: 'a@b.c',
      cognitoSub: 's',
    });
    const pub = await service.findOneMapped('u1');
    expect(pub.email).toBeUndefined();
    expect(pub.cognitoSub).toBeUndefined();
    const priv = await service.findOneMapped('u1', false, true);
    expect(priv).toMatchObject({ email: 'a@b.c', cognitoSub: 's' });
  });

  it('updateUserCoreInfo only applies non-empty values', async () => {
    const { service, users } = build();
    const user = {
      id: 'u1',
      firstName: 'A',
      lastName: 'B',
      preferredUsername: 'p',
    };
    users.findOne.mockResolvedValue(user);
    await service.updateUserCoreInfo('u1', { firstName: 'Z', lastName: '' });
    expect(user).toMatchObject({ firstName: 'Z', lastName: 'B' });
    users.save.mockRejectedValueOnce(new Error('x'));
    await expect(
      service.updateUserCoreInfo('u1', { firstName: 'Q' }),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('findByEmail and findByCognitoSub pass relations through', async () => {
    const { service, users } = build();
    await service.findByEmail('a@b.c', ['profile']);
    expect(users.findOne).toHaveBeenCalledWith({
      where: { email: 'a@b.c' },
      relations: ['profile'],
    });
    await service.findByCognitoSub('s');
    expect(users.findOne).toHaveBeenLastCalledWith({
      where: { cognitoSub: 's' },
      relations: [],
    });
  });
});
