import {
  playbackEventResponseSchema,
  type PlaybackEventRequest,
  type PlaybackEventResponse,
} from '@souniqo/contracts';
import { apiPaths } from './apiPaths';
import type { CallOptions, Transport } from './apiTransport';

/** What the player reports about what it plays. */
export interface PlaybackApi {
  /**
   * Reports one event. `duplicate` is true when the server had already received it (sending an
   * event twice is harmless). Rejects with an `ApiError` when it is not accepted.
   */
  sendPlaybackEvent(
    event: PlaybackEventRequest,
    options?: CallOptions,
  ): Promise<PlaybackEventResponse['data']>;
}

export function playbackApi(transport: Transport): PlaybackApi {
  return {
    sendPlaybackEvent: async (event, options) =>
      (
        await transport.parse(
          await transport.send('POST', apiPaths.playbackEvents, {
            signal: options?.signal,
            body: event,
          }),
          playbackEventResponseSchema,
        )
      ).data,
  };
}
