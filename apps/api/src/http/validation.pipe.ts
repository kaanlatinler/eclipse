import { HttpStatus, StandardSchemaValidationPipe } from '@nestjs/common';
import { ErrorCode } from '@eclipse/shared';
import { ApiError } from './api-error.js';

/** Checks every parameter that declares a `schema`, and replaces it with the parsed value. */
export function createValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) => {
      const fields: Record<string, string[]> = {};
      for (const issue of issues) {
        const path = (issue.path ?? [])
          .map((part) => String(typeof part === 'object' ? part.key : part))
          .join('.');
        (fields[path] ??= []).push(issue.message);
      }
      return new ApiError(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Some values are not valid',
        fields,
      );
    },
  });
}
