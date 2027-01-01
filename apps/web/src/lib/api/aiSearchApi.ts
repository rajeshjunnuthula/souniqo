import {
  aiSearchResponseSchema,
  type AiSearchResult,
} from '@souniqo/contracts';
import { apiPaths } from './apiPaths';
import type { CallOptions, Transport } from './apiTransport';

export interface AiSearchApi {
  /** Songs for a sentence. When the AI cannot help, they come from a normal search, with the reason. */
  aiSearch(text: string, options?: CallOptions): Promise<AiSearchResult>;
}

export function aiSearchApi(transport: Transport): AiSearchApi {
  return {
    aiSearch: async (text, options) =>
      (
        await transport.parse(
          await transport.send('POST', apiPaths.aiSearch, {
            signal: options?.signal,
            body: { text },
          }),
          aiSearchResponseSchema,
        )
      ).data,
  };
}
