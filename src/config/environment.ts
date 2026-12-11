const required = [
  'DB_HOST',
  'DB_PORT',
  'DB_USERNAME',
  'DB_PASSWORD',
  'DB_DATABASE',
  'AWS_REGION',
  'COGNITO_USER_POOL_ID',
  'COGNITO_CLIENT_ID',
  'CORS_ORIGIN',
] as const;

export function parseCorsOrigins(value: string): string[] {
  return [...new Set(value.split(/[,\s]+/).filter(Boolean))];
}

function isHttpUrl(value: string, originOnly = false): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      (!originOnly || url.origin === value)
    );
  } catch {
    return false;
  }
}

export function validateEnvironment(env: Record<string, string | undefined>) {
  const errors: string[] = [];
  for (const key of required) {
    if (!env[key]?.trim()) errors.push(`${key} is required`);
  }

  const nodeEnv = env.NODE_ENV || 'production';
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    errors.push('NODE_ENV must be development, test, or production');
  }
  for (const key of ['THROTTLE_TTL_MS', 'THROTTLE_LIMIT'] as const) {
    if (env[key] && !/^[1-9]\d*$/.test(env[key])) {
      errors.push(`${key} must be a positive integer`);
    }
  }
  for (const key of ['DB_PORT', 'PORT'] as const) {
    const value = env[key];
    if (
      value &&
      (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535)
    ) {
      errors.push(`${key} must be an integer from 1 to 65535`);
    }
  }
  if (env.DB_SSL && !['true', 'false'].includes(env.DB_SSL)) {
    errors.push('DB_SSL must be true or false');
  }

  const origins = parseCorsOrigins(env.CORS_ORIGIN ?? '');
  if (
    env.CORS_ORIGIN &&
    (!origins.length || origins.some((origin) => !isHttpUrl(origin, true)))
  ) {
    errors.push(
      'CORS_ORIGIN must contain HTTP(S) origins separated by commas or whitespace',
    );
  }
  for (const key of ['COGNITO_ISSUER', 'COGNITO_JWKS_URI'] as const) {
    const value = env[key];
    if (value && !isHttpUrl(value))
      errors.push(`${key} must be an HTTP(S) URL`);
  }
  if (env.REDIS_URL && !/^rediss?:\/\//.test(env.REDIS_URL)) {
    errors.push('REDIS_URL must start with redis:// or rediss://');
  }
  if (
    env.RECOMMENDATIONS_CACHE_TTL_SECONDS &&
    !/^[1-9]\d*$/.test(env.RECOMMENDATIONS_CACHE_TTL_SECONDS)
  ) {
    errors.push('RECOMMENDATIONS_CACHE_TTL_SECONDS must be a positive integer');
  }
  if (
    env.LLM_PROVIDER &&
    !['groq', 'gemini'].includes(env.LLM_PROVIDER.toLowerCase())
  ) {
    errors.push('LLM_PROVIDER must be groq or gemini');
  }

  if (errors.length) {
    throw new Error(`Invalid environment configuration: ${errors.join('; ')}`);
  }
  return {
    ...env,
    NODE_ENV: nodeEnv,
    DB_PORT: Number(env.DB_PORT),
    PORT: Number(env.PORT || '3000'),
    DB_SSL: env.DB_SSL === 'true',
    ...(env.THROTTLE_TTL_MS && {
      THROTTLE_TTL_MS: Number(env.THROTTLE_TTL_MS),
    }),
    ...(env.THROTTLE_LIMIT && { THROTTLE_LIMIT: Number(env.THROTTLE_LIMIT) }),
  };
}
