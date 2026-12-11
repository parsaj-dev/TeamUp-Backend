import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import * as request from 'supertest';
import { createApp } from '../../src/bootstrap';
import { applyTestEnv, testDb } from './e2e-env';
import { FakeCognito } from './jwks';

export interface TestContext {
  app: INestApplication;
  cognito: FakeCognito;
  http: () => ReturnType<typeof request>;
  /** Authenticated request builders for a named test person. */
  as: (name: string) => Person;
  close: () => Promise<void>;
}

export interface Person {
  name: string;
  token: string;
  get: (url: string) => request.Test;
  post: (url: string) => request.Test;
  patch: (url: string) => request.Test;
  put: (url: string) => request.Test;
  delete: (url: string) => request.Test;
  /** Provisions the user (first authenticated request) and returns their internal id. */
  id: () => Promise<string>;
}

/** Removes all rows from every application table, keeping the schema. */
export async function truncateAll(): Promise<void> {
  const client = new Client({
    host: testDb.host,
    port: Number(testDb.port),
    user: testDb.username,
    password: testDb.password,
    database: testDb.database,
  });
  await client.connect();
  try {
    const { rows } = await client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'migrations'`,
    );
    if (rows.length) {
      const list = rows.map((r) => `"${r.tablename}"`).join(', ');
      await client.query(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
    }
  } finally {
    await client.end();
  }
}

/**
 * Boots the real application (real guards, pipes, filters, TypeORM) against
 * the test database with a local JWKS standing in for Cognito.
 */
export async function startApp(
  env: Record<string, string> = {},
): Promise<TestContext> {
  applyTestEnv();
  Object.assign(process.env, env);
  await truncateAll();
  const cognito = new FakeCognito();
  await cognito.start();
  const app = await createApp();
  await app.init();

  const server = app.getHttpServer();
  const as = (name: string): Person => {
    const token = cognito.tokenFor(name);
    const withAuth = (method: 'get' | 'post' | 'patch' | 'put' | 'delete') =>
      (url: string) =>
        request(server)[method](url).set('Authorization', `Bearer ${token}`);
    return {
      name,
      token,
      get: withAuth('get'),
      post: withAuth('post'),
      patch: withAuth('patch'),
      put: withAuth('put'),
      delete: withAuth('delete'),
      id: async () => {
        const res = await withAuth('get')('/users/me').expect(200);
        return res.body.id as string;
      },
    };
  };

  return {
    app,
    cognito,
    http: () => request(server),
    as,
    close: async () => {
      await app.close();
      await cognito.stop();
    },
  };
}
