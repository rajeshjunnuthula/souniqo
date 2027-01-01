'use client';

import type { RecommendedTrack } from '@souniqo/contracts';
import { useCallback, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import type { LoadPage } from '@/lib/catalog/trackListLoader';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { shelfPage } from '@/lib/recommendations/shelf';
import { usePlayTrack } from '../catalog/usePlayTrack';
import { MadeForYouView } from './madeForYouView';

/** Songs picked for this person. Pressing one plays it, with the rest of the shelf as the queue. */
export function MadeForYou(): ReactElement {
  const loadPage = useCallback<LoadPage<RecommendedTrack>>(
    async (_cursor, signal) =>
      shelfPage(await defaultApiClient.recommendations({ signal })),
    [],
  );
  const { state } = useTrackList('recommendations', loadPage);
  const playback = usePlayTrack(state.status === 'ready' ? state.tracks : []);
  return <MadeForYouView state={state} playback={playback} />;
}
