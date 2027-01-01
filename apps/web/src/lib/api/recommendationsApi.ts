import {
  recommendationsResponseSchema,
  type Recommendations,
} from '@souniqo/contracts';
import { apiPaths } from './apiPaths';
import type { CallOptions, Transport } from './apiTransport';

export interface RecommendationsApi {
  /** Songs picked for the signed-in person, best first, each with the reason it was picked. */
  recommendations(options?: CallOptions): Promise<Recommendations>;
}

export function recommendationsApi(transport: Transport): RecommendationsApi {
  return {
    recommendations: async (options) =>
      (
        await transport.parse(
          await transport.send('GET', apiPaths.recommendations, {
            signal: options?.signal,
          }),
          recommendationsResponseSchema,
        )
      ).data,
  };
}
