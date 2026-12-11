import {
  BadRequestException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter';
import { requestIdMiddleware } from './request-id.middleware';

function run(exception: unknown, headersSent = false) {
  const json = jest.fn();
  const response = {
    headersSent,
    getHeader: jest.fn().mockReturnValue('req-1'),
    status: jest.fn().mockReturnThis(),
    json,
    end: jest.fn(),
  };
  new HttpExceptionFilter().catch(exception, {
    switchToHttp: () => ({ getResponse: () => response }),
  } as never);
  return { response, json };
}

describe('HttpExceptionFilter', () => {
  it('shapes HttpExceptions with the request id', () => {
    const { response, json } = run(new ForbiddenException('nope'));
    expect(response.status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({
      statusCode: 403,
      message: 'nope',
      error: 'Forbidden',
      requestId: 'req-1',
    });
  });

  it('keeps validation message arrays', () => {
    const { json } = run(new BadRequestException(['a must be a string']));
    expect(json.mock.calls[0][0].message).toEqual(['a must be a string']);
  });

  it('handles string payloads', () => {
    const { json } = run(new HttpException('plain', 418));
    expect(json.mock.calls[0][0]).toMatchObject({
      statusCode: 418,
      message: 'plain',
    });
  });

  it('hides the detail of unexpected errors behind a generic 500', () => {
    const { response, json } = run(new Error('secret db password'));
    expect(response.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(json.mock.calls[0][0])).not.toContain('secret');
    expect(json.mock.calls[0][0].message).toBe('Internal Server Error');
  });

  it('honours a numeric statusCode on foreign errors (e.g. body-parser)', () => {
    const { response } = run({ statusCode: 413 });
    expect(response.status).toHaveBeenCalledWith(413);
  });

  it('only ends the response when headers were already sent', () => {
    const { response, json } = run(new Error('x'), true);
    expect(response.end).toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
  });
});

describe('requestIdMiddleware', () => {
  function call(incoming?: string) {
    const res = { setHeader: jest.fn() };
    const next = jest.fn();
    requestIdMiddleware({ get: () => incoming } as never, res as never, next);
    return { res, next };
  }

  it('reuses a sane incoming id', () => {
    const { res, next } = call('abc-123');
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', 'abc-123');
    expect(next).toHaveBeenCalled();
  });

  it('replaces missing or unsafe ids with a uuid', () => {
    for (const bad of [undefined, 'has spaces', 'x'.repeat(200), 'a\nb']) {
      const { res } = call(bad);
      expect(res.setHeader.mock.calls[0][1]).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});
