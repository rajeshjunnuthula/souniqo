'use client';

import type { MusicMood, Track } from '@souniqo/contracts';
import { useCallback, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { moodTitles } from '@/lib/catalog/moodTitles';
import type { LoadPage } from '@/lib/catalog/trackListLoader';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { SongShelfView } from '../catalog/songShelfView';
import { usePlayTrack } from '../catalog/usePlayTrack';

/** Songs that feel sad, happy and so on, whatever their titles say. */
export function MoodShelf({ mood }: { mood: MusicMood }): ReactElement {
  const loadPage = useCallback<LoadPage<Track>>(
    (_cursor, signal) => defaultApiClient.moodTracks(mood, { signal }),
    [mood],
  );
  const { state } = useTrackList(`moodShelf:${mood}`, loadPage);
  const playback = usePlayTrack(state.status === 'ready' ? state.tracks : []);
  return (
    <SongShelfView title={moodTitles[mood]} state={state} playback={playback} />
  );
}
