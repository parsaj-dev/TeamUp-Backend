import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

function build(cache: object, database = { query: jest.fn() }) {
  const db = { connect: jest.fn().mockResolvedValue(database) };
  const config = { get: jest.fn() };
  return {
    controller: new HealthController(
      db as never,
      config as never,
      cache as never,
    ),
    db,
    database,
  };
}
const memory = { kind: 'memory', health: jest.fn() };

describe('HealthController', () => {
  it('live reports status and version without touching dependencies', () => {
    const { controller, db } = build(memory);
    expect(controller.live()).toMatchObject({ status: 'ok', commitSha: null });
    expect(db.connect).not.toHaveBeenCalled();
  });

  it('ready omits redis when Redis is not configured', async () => {
    const { controller } = build(memory);
    expect(await controller.ready()).toEqual({ status: 'ok', database: 'up' });
  });

  it.each([
    ['up', 'ok'],
    ['down', 'degraded'],
  ])(
    'ready reports redis %s as status %s (never 503)',
    async (redis, status) => {
      const { controller } = build({
        kind: 'redis',
        health: jest.fn().mockResolvedValue(redis),
      });
      expect(await controller.ready()).toEqual({
        status,
        database: 'up',
        redis,
      });
    },
  );

  it('ready is 503 when the database fails, whatever Redis says', async () => {
    const { controller, database } = build({
      kind: 'redis',
      health: jest.fn().mockResolvedValue('up'),
    });
    database.query.mockRejectedValue(new Error('x'));
    await expect(controller.ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
