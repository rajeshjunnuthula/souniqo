import {
  aiSearchTextMaxLength,
  searchQueryMaxLength,
} from '@souniqo/contracts';

/** `words`: songs and artists with these words. `mood`: a sentence, understood by an AI. */
export type SearchMode = 'words' | 'mood';

export interface SearchModeInfo {
  mode: SearchMode;
  label: string;
  placeholder: string;
  maxLength: number;
}

const words: SearchModeInfo = {
  mode: 'words',
  label: 'Songs and artists',
  placeholder: 'Search songs and artists',
  maxLength: searchQueryMaxLength,
};
const mood: SearchModeInfo = {
  mode: 'mood',
  label: 'Describe a mood',
  placeholder: 'Calm piano for studying',
  maxLength: aiSearchTextMaxLength,
};

export const searchModes: readonly SearchModeInfo[] = [words, mood];

export function infoOf(mode: SearchMode): SearchModeInfo {
  return mode === 'mood' ? mood : words;
}

/** What the address says. Anything unknown is an ordinary search. */
export function searchModeOf(raw: string | null): SearchMode {
  return raw === 'mood' ? 'mood' : 'words';
}

/** Shown before anything is sent. */
export const moodPrivacyNote =
  'What you type here is sent to Google Gemini, and Google may use it to improve its products. Your name, email and listening history are never sent.';
