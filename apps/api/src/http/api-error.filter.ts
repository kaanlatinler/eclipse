import { STATUS_CODES } from 'node:http';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiErrorBody } from '@eclipse/shared';
import type { Request, Response } from 'express';
import { ApiError } from './api-error.js';

/** Gives every failure the shape in `@eclipse/shared`, and hides the cause of unexpected ones. */
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const status = this.statusOf(exception);

    if (status >= 500) {
      // The path only: a query string can hold what people searched for.
      this.logger.error(
        `${request.method} ${request.path} failed with ${status}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    if (response.headersSent) {
      response.end();
      return;
    }
    if (exception instanceof ApiError && exception.retryAfterSeconds) {
      response.setHeader('Retry-After', exception.retryAfterSeconds);
    }
    response.status(status).json(this.bodyOf(exception, status));
  }

  private statusOf(exception: unknown): number {
    if (exception instanceof HttpException) return exception.getStatus();
    // body-parser rejects malformed and oversized bodies with plain errors.
    if (exception instanceof Error && 'status' in exception && 'expose' in exception) {
      const { status, expose } = exception;
      if (typeof status === 'number' && status >= 400 && status < 500 && expose === true) {
        return status;
      }
    }
    return HttpStatus.INTERNAL_SERVER_ERROR;
  }

  private bodyOf(exception: unknown, status: number): ApiErrorBody {
    if (exception instanceof ApiError) {
      const { code, message, fields } = exception;
      return { error: { code, message, ...(fields && { fields }) } };
    }
    const name = STATUS_CODES[status] ?? 'Error';
    return { error: { code: name.toUpperCase().replaceAll(/[^A-Z]+/g, '_'), message: name } };
  }
}
