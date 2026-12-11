import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import type { Response } from 'express';
import { REQUEST_ID_HEADER } from './request-id.middleware';

function hasHttpStatus(
  exception: unknown,
): exception is { statusCode: number } {
  return (
    typeof exception === 'object' &&
    exception !== null &&
    'statusCode' in exception &&
    typeof exception.statusCode === 'number' &&
    Number.isInteger(exception.statusCode) &&
    exception.statusCode >= 400 &&
    exception.statusCode <= 599
  );
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : hasHttpStatus(exception)
          ? exception.statusCode
          : 500;
    const payload =
      exception instanceof HttpException ? exception.getResponse() : null;
    const fields =
      typeof payload === 'object' && payload !== null
        ? (payload as { message?: string | string[]; error?: string })
        : undefined;
    const statusText = STATUS_CODES[statusCode] ?? 'Error';
    const requestId = response.getHeader(REQUEST_ID_HEADER);
    if (statusCode >= 500) {
      this.logger.error({ statusCode, requestId }, 'Request failed');
    }
    if (response.headersSent) {
      response.end();
      return;
    }
    response.status(statusCode).json({
      statusCode,
      message:
        fields?.message ?? (typeof payload === 'string' ? payload : statusText),
      error: fields?.error ?? statusText,
      requestId,
    });
  }
}
