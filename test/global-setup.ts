import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

/** Brings the teamup_test database to the latest schema via the real migrations. */
export default function globalSetup(): void {
  const root = join(__dirname, '..');
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DB_HOST: process.env.TEST_DB_HOST ?? '127.0.0.1',
    DB_PORT: process.env.TEST_DB_PORT ?? '5432',
    DB_USERNAME: process.env.TEST_DB_USERNAME ?? 'postgres',
    DB_PASSWORD: process.env.TEST_DB_PASSWORD ?? 'postgres',
    DB_DATABASE: process.env.TEST_DB_DATABASE ?? 'teamup_test',
    DB_SSL: 'false',
  };
  execFileSync(
    join(root, 'node_modules/.bin/ts-node'),
    [
      '-r',
      'tsconfig-paths/register',
      join(root, 'node_modules/typeorm/cli.js'),
      'migration:run',
      '-d',
      'src/database/data-source.ts',
    ],
    { cwd: root, env, stdio: 'pipe' },
  );
}
