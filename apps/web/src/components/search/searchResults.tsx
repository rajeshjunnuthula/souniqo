'use client';

import { moodOfSearch } from '@souniqo/contracts';
import { useSearchParams } from 'next/navigation';
import { useCallback, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { infoOf, searchModeOf } from '@/lib/catalog/searchMode';
import { parseSearchText } from '@/lib/catalog/searchText';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { ListMessage } from '../catalog/listStatus';
import { SearchBox } from '../catalog/searchBox';
import { TrackListView } from '../catalog/trackListView';
import { SongRow } from '../library/songRow';
import { MoodResults } from './moodResults';
import { MoodShelf } from './moodShelf';

/** The search page: the box, and what the address's `q` finds. */
export function SearchResults(): ReactElement {
  const params = useSearchParams();
  const rawText = params.get('q');
  const mode = searchModeOf(params.get('by'));
  const search = parseSearchText(rawText, infoOf(mode).maxLength);
  return (
    <>
      <h1 className="page-title">Search</h1>
      <SearchBox
        key={`${mode}:${rawText ?? ''}`}
        initialText={rawText ?? ''}
        initialMode={mode}
      />
      {search.kind === 'empty' ? (
        <ListMessage
          isProblem={false}
          message="Search for songs and artists, or describe a mood."
        />
      ) : null}
      {search.kind === 'tooLong' ? (
        <ListMessage
          isProblem
          message="That search is too long. Try fewer words."
        />
      ) : null}
      {search.kind === 'valid' && mode === 'words' ? (
        <WordResults text={search.text} />
      ) : null}
      {search.kind === 'valid' && mode === 'mood' ? (
        <MoodResults key={search.text} text={search.text} />
      ) : null}
    </>
  );
}

/** What the words find. Under a row of songs with that feeling when the words are just a mood. */
function WordResults({ text }: { text: string }): ReactElement {
  const mood = moodOfSearch(text);
  if (mood === undefined) {
    return <Results text={text} />;
  }
  return (
    <>
      <MoodShelf mood={mood} />
      <h2 className="search-heading">Songs and artists for “{text}”</h2>
      <Results text={text} />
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
