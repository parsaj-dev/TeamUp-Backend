// Environment for every e2e worker. Runs before any application module loads.
// Real credentials never reach the tests: external services are local or mocked.
export const testDb = {
  host: process.env.TEST_DB_HOST ?? '127.0.0.1',
  port: process.env.TEST_DB_PORT ?? '5432',
  username: process.env.TEST_DB_USERNAME ?? 'postgres',
  password: process.env.TEST_DB_PASSWORD ?? 'postgres',
  database: process.env.TEST_DB_DATABASE ?? 'teamup_test',
};

export const COGNITO_REGION = 'ca-central-1';
export const COGNITO_POOL = 'ca-central-1_TestPool';
export const COGNITO_CLIENT = 'test-client-id';
export const ISSUER = `https://cognito-idp.${COGNITO_REGION}.amazonaws.com/${COGNITO_POOL}`;

export function applyTestEnv(): void {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DB_HOST: testDb.host,
    DB_PORT: testDb.port,
    DB_USERNAME: testDb.username,
    DB_PASSWORD: testDb.password,
    DB_DATABASE: testDb.database,
    DB_SSL: 'false',
    AWS_REGION: COGNITO_REGION,
    COGNITO_USER_POOL_ID: COGNITO_POOL,
    COGNITO_CLIENT_ID: COGNITO_CLIENT,
    CORS_ORIGIN: 'http://localhost:5173',
    THROTTLE_LIMIT: '100000',
    GROQ_API_KEY: 'test-groq-key',
    LLM_PROVIDER: 'groq',
    LLM_MODEL: '',
    GEMINI_API_KEY: '',
  });
  delete process.env.REDIS_URL;
  delete process.env.COGNITO_ISSUER;
  delete process.env.COGNITO_JWKS_URI;
}

applyTestEnv();
