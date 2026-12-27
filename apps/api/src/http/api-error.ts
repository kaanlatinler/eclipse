import { HttpException, type HttpStatus } from '@nestjs/common';

/** A failure the client is meant to handle. `code` is part of the API contract. */
export class ApiError extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string[]>,
    readonly retryAfterSeconds?: number,
  ) {
    super(message, status);
  }
}
