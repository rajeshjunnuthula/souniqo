import { ApiException } from '../common/apiException.js';
import type { EventTimeCheck } from './playbackEvent.js';

function invalid(field: string, message: string): ApiException {
  return new ApiException(400, 'VALIDATION_ERROR', 'The request is invalid.', [
    { field, message },
  ]);
}

export function badEventTime(
  problem: Exclude<EventTimeCheck, 'ok'>,
): ApiException {
  return invalid(
    'occurredAt',
    problem === 'future'
      ? 'This time is in the future.'
      : 'This event is too old to be accepted.',
  );
}

export function listenedLongerThanTheSong(): ApiException {
  return invalid('listenedMs', 'This is longer than the song.');
}
