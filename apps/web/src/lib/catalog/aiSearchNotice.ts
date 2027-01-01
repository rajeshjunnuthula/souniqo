import { moodTitles } from './moodTitles';
import type {
  AiSearchFallbackReason,
  AiSearchResult,
} from '@souniqo/contracts';

const whyNormalSearch: Record<
  Exclude<AiSearchFallbackReason, 'notMusic'>,
  string
> = {
  personalLimit:
    "You've used all your AI searches for today. They're back tomorrow.",
  appLimit:
    "SOUNIQO's AI searches are used up for today. They're back tomorrow.",
  unavailable: "AI search isn't available right now.",
};

/** The line above the songs (or in their place), so nobody wonders where they came from. */
export function aiSearchNotice(result: AiSearchResult): string {
  const hasSongs = result.tracks.length > 0;
  if (result.source === 'ai') {
    const wanted = [...result.searches];
    if (result.mood !== null) {
      wanted.push(moodTitles[result.mood].toLowerCase());
    }
    const searched = `Searched for: ${[...new Set(wanted)].join(' · ')}`;
    return hasSongs
      ? searched
      : `${searched}. No songs found. Try describing it in other words.`;
  }
  if (result.reason === 'notMusic') {
    return "That didn't sound like music. Try a mood, an activity or an artist.";
  }
  const found = hasSongs
    ? "Here's what a normal search found."
    : 'A normal search found no songs. Try other words.';
  return `${whyNormalSearch[result.reason]} ${found}`;
}
