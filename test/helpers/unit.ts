import { QueryFailedError } from 'typeorm';

/** A repository stub where every method is a jest mock. */
export function mockRepo(extra: Record<string, jest.Mock> = {}) {
  return {
    findOne: jest.fn(),
    findOneOrFail: jest.fn(),
    find: jest.fn(),
    create: jest.fn((v: unknown) => ({ ...(v as object) })),
    save: jest.fn((v: unknown) => Promise.resolve(v)),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    update: jest.fn(),
    createQueryBuilder: jest.fn(),
    ...extra,
  };
}

/** Chainable query builder stub; records every where clause. */
export function mockQueryBuilder(result: [unknown[], number] = [[], 0]) {
  const wheres: string[] = [];
  const qb: Record<string, jest.Mock> & { wheres: string[] } = {
    wheres,
  } as never;
  for (const name of [
    'leftJoinAndSelect',
    'skip',
    'take',
    'orderBy',
  ]) {
    qb[name] = jest.fn(() => qb);
  }
  qb.andWhere = jest.fn((clause: string) => {
    wheres.push(clause);
    return qb;
  });
  qb.getManyAndCount = jest.fn().mockResolvedValue(result);
  return qb;
}

export function uniqueViolation(constraint: string, code = '23505') {
  const driverError = Object.assign(new Error(`duplicate key ${constraint}`), {
    code,
  });
  return new QueryFailedError('INSERT', [], driverError);
}
