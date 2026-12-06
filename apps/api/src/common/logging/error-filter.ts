import { ArgumentsHost, Catch, HttpException, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import * as Sentry from '@sentry/node';
import { requestContext } from './request-context.js';

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) {
      const context = requestContext.getStore();
      if (Sentry.getClient()) Sentry.captureException(exception, { tags: {
        requestId: context?.requestId ?? '', orderCode: context?.orderCode ?? '', userId: context?.userId ?? '',
      } });
    }
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      response.status(status).json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }
    response.status(500).json({ statusCode: 500, message: 'Internal server error' });
  }
}
