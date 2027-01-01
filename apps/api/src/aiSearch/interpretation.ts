import {
  aiSearchPhraseCount,
  aiSearchPhraseMaxLength,
  musicMoodSchema,
  trendingGenreSchema,
} from '@souniqo/contracts';
import { z } from 'zod';

const phraseSchema = z
  .string()
  .transform((text) => text.replace(/[\s\p{Cc}]+/gu, ' ').trim())
  .pipe(z.string().min(1).max(aiSearchPhraseMaxLength));

/**
 * What a sentence means, as things to search for. Checked strictly, because it comes from an AI.
 * No searches means the sentence was not about music.
 */
export const interpretationSchema = z.object({
  searches: z.array(phraseSchema).max(aiSearchPhraseCount),
  /** An unknown genre or mood is dropped: the searches are still good without it. */
  genre: trendingGenreSchema.nullable().catch(null),
  mood: musicMoodSchema.nullable().catch(null),
});
export type Interpretation = z.infer<typeof interpretationSchema>;

/** Turns a sentence into searches. It is given the sentence and nothing about who wrote it. */
export interface SearchInterpreter {
  /** Rejects with `InterpretationError` when there is no usable answer. */
  interpret(text: string): Promise<Interpretation>;
}

/** The message is safe to log: it never holds the sentence, the answer or the key. */
export class InterpretationError extends Error {
  override readonly name = 'InterpretationError';
}
