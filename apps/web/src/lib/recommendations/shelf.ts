import type {
  RecommendationReason,
  Recommendations,
  RecommendedTrack,
} from '@souniqo/contracts';
import type { Page } from '../catalog/trackListLoader';

/**
 * The songs for "Made for you". None for someone we do not know yet: theirs would only repeat the
 * trending shelf under a title that is not true.
 */
export function shelfPage({
  basis,
  tracks,
}: Recommendations): Page<RecommendedTrack> {
  return { tracks: basis === 'taste' ? tracks : [], nextCursor: null };
}

/** The line under a song that says why it is there. The artist's name is already on the card. */
export function reasonText(reason: RecommendationReason): string {
  switch (reason.kind) {
    case 'artist':
      return 'An artist you like';
    case 'genre':
      return `Because you like ${reason.genre}`;
    case 'trending':
      return 'Trending now';
  }
}
