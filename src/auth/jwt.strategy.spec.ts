import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

const base = {
  token_use: 'id',
  sub: 'sub-1',
  exp: Math.floor(Date.now() / 1000) + 600,
  email: 'ann@example.com',
  email_verified: true,
  given_name: 'Ann',
  family_name: 'Lee',
  preferred_username: 'ann',
};

function build() {
  const env: Record<string, string> = {
    AWS_REGION: 'ca-central-1',
    COGNITO_USER_POOL_ID: 'pool',
    COGNITO_CLIENT_ID: 'client',
  };
  const config = {
    get: (k: string) => env[k],
    getOrThrow: (k: string) => env[k],
  };
  const users = {
    findByCognitoSub: jest.fn(),
    createOrUpdateFromCognito: jest.fn<Promise<object>, [object, boolean]>(
      (dto) => Promise.resolve({ id: 'u1', ...dto }),
    ),
  };
  const strategy = new JwtStrategy(config as never, users as never);
  return { strategy, users };
}

describe('JwtStrategy.validate', () => {
  it('returns the existing user for a known sub without writing', async () => {
    const { strategy, users } = build();
    users.findByCognitoSub.mockResolvedValue({ id: 'u1' });
    await expect(strategy.validate(base)).resolves.toEqual({ id: 'u1' });
    expect(users.createOrUpdateFromCognito).not.toHaveBeenCalled();
  });

  it('provisions a new user from the token claims', async () => {
    const { strategy, users } = build();
    users.findByCognitoSub.mockResolvedValue(null);
    await strategy.validate(base);
    expect(users.createOrUpdateFromCognito).toHaveBeenCalledWith(
      {
        cognitoSub: 'sub-1',
        email: 'ann@example.com',
        firstName: 'Ann',
        lastName: 'Lee',
        preferredUsername: 'ann',
      },
      true,
    );
  });

  it('passes emailVerified=false for unverified or string-"false" claims', async () => {
    const { strategy, users } = build();
    users.findByCognitoSub.mockResolvedValue(null);
    await strategy.validate({ ...base, email_verified: false });
    await strategy.validate({ ...base, email_verified: 'false' });
    await strategy.validate({ ...base, email_verified: undefined });
    for (const call of users.createOrUpdateFromCognito.mock.calls) {
      expect(call[1]).toBe(false);
    }
    await strategy.validate({ ...base, email_verified: 'true' });
    expect(users.createOrUpdateFromCognito.mock.lastCall?.[1]).toBe(true);
  });

  it('defaults missing name claims to empty strings', async () => {
    const { strategy, users } = build();
    users.findByCognitoSub.mockResolvedValue(null);
    await strategy.validate({
      token_use: 'id',
      sub: 's',
      exp: base.exp,
      email: 'a@b.c',
    });
    expect(users.createOrUpdateFromCognito.mock.lastCall?.[0]).toMatchObject({
      firstName: '',
      lastName: '',
      preferredUsername: '',
    });
  });

  it.each([
    ['an access token', { ...base, token_use: 'access' }],
    ['a missing sub', { ...base, sub: undefined }],
    ['an empty sub', { ...base, sub: '' }],
    ['a missing exp', { ...base, exp: undefined }],
    ['a non-numeric exp', { ...base, exp: 'soon' as never }],
  ])('rejects %s', async (_label, claims) => {
    const { strategy, users } = build();
    await expect(strategy.validate(claims as never)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(users.findByCognitoSub).not.toHaveBeenCalled();
  });

  it('rejects a new user whose token has no email', async () => {
    const { strategy, users } = build();
    users.findByCognitoSub.mockResolvedValue(null);
    await expect(
      strategy.validate({ ...base, email: undefined }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      strategy.validate({ ...base, email: '   ' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(users.createOrUpdateFromCognito).not.toHaveBeenCalled();
  });
});
