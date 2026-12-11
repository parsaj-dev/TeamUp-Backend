import { ConfigService } from '@nestjs/config';
import type { Params } from 'nestjs-pino';
import { REQUEST_ID_HEADER } from '../common/request-id.middleware';

export function httpLogging(config: ConfigService): Params {
  const development = config.get('NODE_ENV') === 'development';
  return {
    pinoHttp: {
      level:
        config.get('NODE_ENV') === 'test'
          ? 'silent'
          : development
            ? 'debug'
            : 'info',
      transport: development
        ? { target: 'pino-pretty', options: { colorize: true } }
        : undefined,
      genReqId: (_req, res) => String(res.getHeader(REQUEST_ID_HEADER)),
      wrapSerializers: false,
      serializers: {
        req: (req: { id: string; method: string }) => ({
          id: req.id,
          method: req.method,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        err: () => undefined,
      },
      customSuccessMessage: () => 'Request completed',
      customErrorMessage: () => 'Request failed',
    },
  };
}
