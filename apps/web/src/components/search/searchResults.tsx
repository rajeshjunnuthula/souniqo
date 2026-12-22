'use client';

import { Button } from '@heroui/react';
import { useSearchParams } from 'next/navigation';
import { useCallback, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { parseSearchText } from '@/lib/catalog/searchText';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { ListMessage, RowSkeletons } from '../catalog/listStatus';
import { SearchBox } from '../catalog/searchBox';
import { usePlayTrack } from '../catalog/usePlayTrack';
import { TrackRow } from '../music/trackRow';

/** The search page: the box, and what the address's `q` finds. */
export function SearchResults(): ReactElement {
  const rawText = useSearchParams().get('q');
  const search = parseSearchText(rawText);
  return (
    <>
      <h1 className="page-title">Search</h1>
      <SearchBox key={rawText ?? ''} initialText={rawText ?? ''} />
      {search.kind === 'empty' ? (
        <ListMessage
          isProblem={false}
          message="Search for songs and artists."
        />
      ) : null}
      {search.kind === 'tooLong' ? (
        <ListMessage
          isProblem
          message="That search is too long. Try fewer words."
        />
      ) : null}
      {search.kind === 'valid' ? <Results text={search.text} /> : null}
    </>
  );
}

function Results({ text }: { text: string }): ReactElement {
  const loadPage = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      defaultApiClient.searchTracks({ q: text, cursor }, { signal }),
    [text],
  );
  const { state, loadMore, retry } = useTrackList(`search:${text}`, loadPage);
  const tracks = state.status === 'ready' ? state.tracks : [];
  const playback = usePlayTrack(tracks);

  switch (state.status) {
    case 'loading':
      return <RowSkeletons />;
    case 'error':
      return (
        <ListMessage
          isProblem
          message={state.message}
          actionLabel="Try again"
          onAction={retry}
        />
      );
    case 'ready':
      if (state.tracks.length === 0) {
        return (
          <ListMessage
            isProblem={false}
            message={`No results for "${text}". Check the spelling or try different words.`}
          />
        );
      }
      return (
        <>
          <ul className="track-list" aria-label={`Results for ${text}`}>
            {state.tracks.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                position={index + 1}
                isCurrent={playback.isCurrent(track)}
                isPlaying={playback.isPlaying}
                onPlay={playback.play}
              />
            ))}
          </ul>
          {state.moreMessage === undefined ? null : (
            <p className="list-message__text" role="alert">
              {state.moreMessage}
            </p>
          )}
          {state.nextCursor === null ? null : (
            <div className="load-more">
              <Button
                variant="secondary"
                isPending={state.isLoadingMore}
                onPress={loadMore}
              >
                {state.moreMessage === undefined ? 'Load more' : 'Try again'}
              </Button>
            </div>
          )}
        </>
      );
  }
}
