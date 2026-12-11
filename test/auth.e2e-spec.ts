import { generateKeyPairSync } from 'node:crypto';
import { DataSource } from 'typeorm';
import { startApp, TestContext } from './helpers/app';

describe('Authentication (real JwtStrategy, local JWKS)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(() => ctx.close());

  const bearer = (token: string) => `Bearer ${token}`;

  describe('rejections', () => {
    it('401 without a token', async () => {
      const res = await ctx.http().get('/users/me').expect(401);
      expect(res.body).toMatchObject({
        statusCode: 401,
        error: 'Unauthorized',
      });
      expect(res.body.requestId).toEqual(res.headers['x-request-id']);
    });

    it('401 for a malformed token', async () => {
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer('not.a.jwt'))
        .expect(401);
    });

    it('401 for a non-bearer scheme', async () => {
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', `Basic ${ctx.cognito.tokenFor('alice')}`)
        .expect(401);
    });

    it('401 for an expired token', async () => {
      const token = ctx.cognito.tokenFor('alice', {
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token))
        .expect(401);
    });

    it('401 for a token signed by a different key', async () => {
      const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const token = ctx.cognito.sign(
        { sub: 'sub-x', email: 'x@example.com' },
        { key: other.privateKey },
      );
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token))
        .expect(401);
    });

    it('401 for an unknown key id', async () => {
      const token = ctx.cognito.sign(
        { sub: 'sub-x', email: 'x@example.com' },
        { kid: 'does-not-exist' },
      );
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token))
        .expect(401);
    });

    it('401 for the wrong audience', async () => {
      const token = ctx.cognito.tokenFor('alice', { aud: 'some-other-client' });
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token))
        .expect(401);
    });

    it('401 for the wrong issuer', async () => {
      const token = ctx.cognito.tokenFor('alice', {
        iss: 'https://evil.example.com/pool',
      });
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token))
        .expect(401);
    });

    it('401 for an access token (only ID tokens are accepted)', async () => {
      const token = ctx.cognito.tokenFor('alice', { token_use: 'access' });
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token))
        .expect(401);
    });

    it('401 for alg=none and for HS256 tokens', async () => {
      const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(
        JSON.stringify({ sub: 's', email: 'a@b.c', token_use: 'id' }),
      ).toString('base64url')}.`;
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(none))
        .expect(401);
      const hs = ctx.cognito.sign({ sub: 's' }, { alg: 'HS256' });
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(hs))
        .expect(401);
    });

    it('401 for a token with no email for a user who does not exist yet', async () => {
      const token = ctx.cognito.tokenFor('noemail', { email: null as never });
      await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token))
        .expect(401);
    });

    it('does not create users for rejected tokens', async () => {
      const rows = await ctx.app
        .get(DataSource)
        .query(
          `SELECT count(*)::int AS n FROM users WHERE email = 'noemail@example.com'`,
        );
      expect(rows[0].n).toBe(0);
    });
  });

  describe('auto-provisioning', () => {
    it('creates the user and an empty profile on the first request', async () => {
      const res = await ctx.as('alice').get('/users/me').expect(200);
      expect(res.body).toMatchObject({
        cognitoSub: 'sub-alice',
        email: 'alice@example.com',
        firstName: 'Alice',
        lastName: 'Tester',
        preferredUsername: 'alice',
      });
      expect(res.body.profile).toBeDefined();
      const profile = await ctx.as('alice').get('/profiles/me').expect(200);
      expect(profile.body.userId).toBe(res.body.id);
    });

    it('is idempotent: later requests reuse the same user', async () => {
      const first = await ctx.as('alice').id();
      const second = await ctx.as('alice').id();
      expect(second).toBe(first);
      const rows = await ctx.app
        .get(DataSource)
        .query(
          `SELECT count(*)::int AS n FROM users WHERE "cognitoSub" = 'sub-alice'`,
        );
      expect(rows[0].n).toBe(1);
    });

    it('POST /users/sync requires a token and returns the caller', async () => {
      await ctx.http().post('/users/sync').expect(401);
      const res = await ctx.as('alice').post('/users/sync').expect(201);
      expect(res.body.email).toBe('alice@example.com');
    });

    it('reconciles a recreated Cognito user (new sub, same verified email)', async () => {
      const originalId = await ctx.as('carol').id();
      const token = ctx.cognito.tokenFor('carol', { sub: 'sub-carol-v2' });
      const res = await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token))
        .expect(200);
      expect(res.body.id).toBe(originalId);
      expect(res.body.cognitoSub).toBe('sub-carol-v2');
    });

    it('does not take over an account through an unverified email', async () => {
      await ctx.as('dave').id();
      const token = ctx.cognito.tokenFor('dave', {
        sub: 'sub-mallory',
        email_verified: false,
      });
      // A new row would collide with the unique email, so the request is refused.
      const res = await ctx
        .http()
        .get('/users/me')
        .set('Authorization', bearer(token));
      expect(res.status).toBe(409);
      const rows = await ctx.app
        .get(DataSource)
        .query(
          `SELECT "cognitoSub" FROM users WHERE email = 'dave@example.com'`,
        );
      expect(rows).toEqual([{ cognitoSub: 'sub-dave' }]);
    });
  });

  describe('the JWKS dependency', () => {
    it('caches signing keys instead of fetching on every request', async () => {
      const before = ctx.cognito.requests;
      for (let i = 0; i < 5; i++)
        await ctx.as('alice').get('/users/me').expect(200);
      expect(ctx.cognito.requests - before).toBeLessThanOrEqual(1);
    });
  });
});
