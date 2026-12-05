import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { ApiErrorBody, ErrorCode } from '@leagueforge/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from './app-error.js';

const codeForStatus = (status: number): ErrorCode => {
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate_limited';
  if (status >= 400 && status < 500) return 'validation_failed';
  return 'internal_error';
};

// Every error leaves the API in one shape, tagged with the request ID from the logs
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();

    let status = 500;
    let body: ApiErrorBody['error'];

    if (exception instanceof AppError) {
      status = exception.status;
      body = { code: exception.code, message: exception.message, fields: exception.fields };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const code = codeForStatus(status);
      body = { code, message: status === 404 ? 'Not found' : exception.message };
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
      body = { code: 'internal_error', message: 'Something went wrong' };
    }

    void reply.status(status).send({ error: { ...body, requestId: request.id } });
  }
}
