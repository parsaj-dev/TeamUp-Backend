import { parseCorsOrigins, validateEnvironment } from './environment';

const valid = {
  DB_HOST: 'localhost',
  DB_PORT: '5432',
  DB_USERNAME: 'u',
  DB_PASSWORD: 'p',
  DB_DATABASE: 'd',
  AWS_REGION: 'ca-central-1',
  COGNITO_USER_POOL_ID: 'pool',
  COGNITO_CLIENT_ID: 'client',
  CORS_ORIGIN: 'https://teamup.parsaj.dev',
};

describe('validateEnvironment', () => {
  it('coerces types and applies defaults', () => {
    const env = validateEnvironment({ ...valid, DB_SSL: 'true' });
    expect(env).toMatchObject({
      DB_PORT: 5432,
      PORT: 3000,
      DB_SSL: true,
      NODE_ENV: 'production',
    });
  });

  it('lists every missing required variable', () => {
    expect(() => validateEnvironment({})).toThrow(
      /DB_HOST is required.*COGNITO_CLIENT_ID is required/,
    );
  });

  it.each([
    [{ NODE_ENV: 'staging' }, /NODE_ENV/],
    [{ DB_PORT: 'abc' }, /DB_PORT/],
    [{ PORT: '70000' }, /PORT/],
    [{ DB_SSL: 'yes' }, /DB_SSL/],
    [{ CORS_ORIGIN: 'teamup.parsaj.dev' }, /CORS_ORIGIN/],
    [{ CORS_ORIGIN: 'https://a.dev/path' }, /CORS_ORIGIN/],
    [{ COGNITO_ISSUER: 'not-a-url' }, /COGNITO_ISSUER/],
    [{ COGNITO_JWKS_URI: 'ftp://x' }, /COGNITO_JWKS_URI/],
    [{ LLM_PROVIDER: 'openai' }, /LLM_PROVIDER/],
  ])('rejects %j', (override, message) => {
    expect(() => validateEnvironment({ ...valid, ...override })).toThrow(
      message,
    );
  });

  it('accepts a list of origins separated by commas or spaces', () => {
    expect(
      parseCorsOrigins('https://a.dev, https://b.dev  https://a.dev'),
    ).toEqual(['https://a.dev', 'https://b.dev']);
    expect(() =>
      validateEnvironment({
        ...valid,
        CORS_ORIGIN: 'https://a.dev http://localhost:5173',
      }),
    ).not.toThrow();
  });
});

describe('validateEnvironment: cache settings', () => {
  it('accepts redis URLs, including rediss://', () => {
    for (const REDIS_URL of [
      'redis://localhost:6379/1',
      'rediss://default:pw@x.upstash.io:6379',
    ]) {
      expect(() => validateEnvironment({ ...valid, REDIS_URL })).not.toThrow();
    }
  });

  it.each([
    [{ REDIS_URL: 'http://localhost' }, /REDIS_URL/],
    [
      { RECOMMENDATIONS_CACHE_TTL_SECONDS: '0' },
      /RECOMMENDATIONS_CACHE_TTL_SECONDS/,
    ],
    [
      { RECOMMENDATIONS_CACHE_TTL_SECONDS: 'soon' },
      /RECOMMENDATIONS_CACHE_TTL_SECONDS/,
    ],
    [{ THROTTLE_LIMIT: '-1' }, /THROTTLE_LIMIT/],
  ])('rejects %j', (override, message) => {
    expect(() => validateEnvironment({ ...valid, ...override })).toThrow(
      message,
    );
  });
});
