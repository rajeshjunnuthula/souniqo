import { Injectable, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ApiException } from './apiException.js';

/** Validates a request body against a shared Zod schema and returns the parsed (normalized) value. */
@Injectable()
export class ZodValidationPipe<
  TSchema extends z.ZodType,
> implements PipeTransform {
  constructor(private readonly schema: TSchema) {}

  transform(value: unknown): z.output<TSchema> {
    const result = this.schema.safeParse(value);
    if (result.success) {
      return result.data;
    }
    // Field names and rule messages only: submitted values (passwords!) are never echoed back.
    throw new ApiException(
      400,
      'VALIDATION_ERROR',
      'The request is invalid.',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        message: issue.message,
      })),
    );
  }
}
