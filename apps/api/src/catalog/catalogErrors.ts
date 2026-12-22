import { Prisma } from '@souniqo/database';
import { ApiException } from '../common/apiException.js';

export function upstreamUnavailable(): ApiException {
  return new ApiException(
    502,
    'UPSTREAM_UNAVAILABLE',
    'The music service is not responding. Try again soon.',
  );
}

export function trackUnavailable(): ApiException {
  return new ApiException(
    410,
    'TRACK_UNAVAILABLE',
    'This track is not available.',
  );
}

export function trackNotFound(): ApiException {
  return new ApiException(404, 'NOT_FOUND', 'Track not found.');
}

export function storageUnavailable(): ApiException {
  return new ApiException(
    503,
    'SERVICE_UNAVAILABLE',
    'The service is temporarily unavailable.',
  );
}

export function invalidCursor(): ApiException {
  return new ApiException(400, 'VALIDATION_ERROR', 'The request is invalid.', [
    { field: 'cursor', message: 'This page link is not valid.' },
  ]);
}

export function invalidSearchText(): ApiException {
  return new ApiException(400, 'VALIDATION_ERROR', 'The request is invalid.', [
    { field: 'q', message: 'Enter something to search for.' },
  ]);
}

/** Prisma codes that mean "the database cannot be reached right now" (not a bug in a query). */
const databaseUnreachableCodes: readonly string[] = [
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
];

export function isDatabaseUnreachable(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    databaseUnreachableCodes.includes(error.code)
  );
}
