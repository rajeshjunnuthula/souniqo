'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { parseSearchText } from '@/lib/catalog/searchText';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { ListMessage } from '../catalog/listStatus';
import { SearchBox } from '../catalog/searchBox';
import { TrackListView } from '../catalog/trackListView';
import { SongRow } from '../library/songRow';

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
  const list = useTrackList(`search:${text}`, loadPage);
  return (
    <TrackListView
      list={list}
      label={`Results for ${text}`}
      emptyMessage={`No results for "${text}". Check the spelling or try different words.`}
      renderRow={(song, index, playback) => (
        <SongRow key={song.id} song={song} index={index} playback={playback} />
      )}
    />
  );
}
