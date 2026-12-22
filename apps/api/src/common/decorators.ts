import { SetMetadata } from '@nestjs/common';

export const isPublicKey = 'souniqo:isPublic';
export const skipEnvelopeKey = 'souniqo:skipEnvelope';

/** Marks a route as reachable without logging in. Everything else requires a session. */
export const Public = () => SetMetadata(isPublicKey, true);

/** Marks a route whose response must not be wrapped in { data, meta } (health checks). */
export const SkipEnvelope = () => SetMetadata(skipEnvelopeKey, true);
