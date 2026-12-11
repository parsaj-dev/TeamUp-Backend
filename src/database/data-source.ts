import 'reflect-metadata';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import { entities } from './entities';

if (process.env.NODE_ENV !== 'test') loadEnv({ quiet: true });

/**
 * DataSource used by the TypeORM CLI (migration:*), the baseline script and
 * the e2e global setup. The application itself builds its connection in
 * AppModule from the same entity list; schema changes only ever happen
 * through migrations (synchronize is off everywhere).
 */
export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  ssl: process.env.DB_SSL === 'true',
  entities,
  migrations: [__dirname + '/../migrations/*.{ts,js}'],
  synchronize: false,
});
