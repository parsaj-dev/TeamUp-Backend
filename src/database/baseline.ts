import dataSource from './data-source';

/**
 * Adopts a database that was created by TypeORM `synchronize` (before
 * migrations existed): if the application tables are already there but the
 * migrations table has no row for the initial migration, record the initial
 * migration as applied. Nothing is created, altered or dropped besides the
 * migrations bookkeeping table. In every other case this is a no-op.
 */
async function main() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  try {
    const initial = [...dataSource.migrations]
      .map((m) => ({
        name: m.name ?? m.constructor.name,
        timestamp: Number(/(\d{13})$/.exec(m.name ?? m.constructor.name)?.[1]),
      }))
      .sort((a, b) => a.timestamp - b.timestamp)[0];
    if (!initial) throw new Error('No migrations found');

    if (!(await runner.hasTable('users'))) {
      console.log('baseline: no application tables yet, nothing to adopt.');
      return;
    }
    if (await runner.hasTable('migrations')) {
      const rows = (await runner.query(
        'SELECT 1 FROM "migrations" WHERE "name" = $1',
        [initial.name],
      )) as unknown[];
      if (rows.length) {
        console.log(`baseline: ${initial.name} already recorded, no-op.`);
        return;
      }
    } else {
      await runner.query(
        'CREATE TABLE "migrations" ("id" SERIAL NOT NULL, "timestamp" bigint NOT NULL, "name" character varying NOT NULL, CONSTRAINT "PK_migrations_id" PRIMARY KEY ("id"))',
      );
    }
    await runner.query(
      'INSERT INTO "migrations" ("timestamp", "name") VALUES ($1, $2)',
      [initial.timestamp, initial.name],
    );
    console.log(`baseline: recorded ${initial.name} as applied.`);

    const drift = await dataSource.driver.createSchemaBuilder().log();
    if (drift.upQueries.length) {
      console.warn(
        `baseline: WARNING existing schema differs from the entities (${drift.upQueries.length} statements). Review with migration:generate.`,
      );
      for (const q of drift.upQueries) console.warn('  ' + q.query);
    }
  } finally {
    await runner.release();
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
