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
