'use client';

import { Button, Dropdown, toast } from '@heroui/react';
import type { PlaylistSummary } from '@souniqo/contracts';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState, type ReactElement } from 'react';
import { defaultApiClient } from '@/lib/api/defaultClient';
import { describeChangeFailure } from '@/lib/library/changeFailure';
import { formatSongCount, formatTotalLength } from '@/lib/library/formatTime';
import { moveItem, removeItem } from '@/lib/library/listEdits';
import { useTrackList } from '@/lib/catalog/useTrackList';
import { routes } from '@/lib/routes';
import { TrackListView } from '../catalog/trackListView';
import { Icon } from '../icons/icon';
import { LibraryHeader } from './libraryHeader';
import { usePlaylists } from './libraryProvider';
import { DeletePlaylistDialog, PlaylistNameDialog } from './playlistDialogs';
import { PlaylistCover } from './playlistCover';
import { PlayShuffleButtons } from './playShuffleButtons';
import { SongRow } from './songRow';
import type { MoveTarget } from './trackMenu';

function metaOf(summary: PlaylistSummary | undefined): string {
  if (summary === undefined) {
    return ' ';
  }
  return summary.trackCount === 0
    ? formatSongCount(0)
    : `${formatSongCount(summary.trackCount)} · ${formatTotalLength(summary.durationMs)}`;
}

/** One playlist: its songs in order, with rename, delete, remove and move. */
export function PlaylistPage({
  playlistId,
}: {
  playlistId: string;
}): ReactElement {
  const router = useRouter();
  const playlists = usePlaylists();
  const [summary, setSummary] = useState<PlaylistSummary | undefined>(
    undefined,
  );
  const [isRenaming, setIsRenaming] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletePending, setDeletePending] = useState(false);

  const loadPage = useCallback(
    async (cursor: string | undefined, signal: AbortSignal) => {
      const detail = await defaultApiClient.playlist(
        playlistId,
        { cursor },
        { signal },
      );
      setSummary(detail.playlist);
      return { tracks: detail.tracks, nextCursor: detail.nextCursor };
    },
    [playlistId],
  );
  const list = useTrackList(`playlist:${playlistId}`, loadPage);
  const songs = list.state.status === 'ready' ? list.state.tracks : [];

  /** An edit that did not work: show why, and show what the server really has. */
  function undo(error: unknown): void {
    toast.danger(describeChangeFailure(error));
    list.reload();
  }

  function remove(songId: string): void {
    list.edit((current) => removeItem(current, songId));
    setSummary((current) =>
      current === undefined
        ? current
        : { ...current, trackCount: Math.max(0, current.trackCount - 1) },
    );
    defaultApiClient.removeFromPlaylist(playlistId, songId).then(() => {
      playlists.reload();
    }, undo);
  }

  function move(songId: string, index: number, target: MoveTarget): void {
    const position =
      target === 'top' ? 0 : target === 'up' ? index - 1 : index + 1;
    list.edit((current) => moveItem(current, songId, position));
    defaultApiClient
      .moveInPlaylist(playlistId, songId, position)
      .then((updated) => {
        setSummary(updated);
        playlists.update(updated);
      }, undo);
  }

  async function confirmDelete(): Promise<void> {
    setDeletePending(true);
    const result = await playlists.remove(playlistId);
    setDeletePending(false);
    if (result.kind === 'deleted') {
      toast.success('Playlist deleted');
      router.replace(routes.library);
    } else {
      toast.danger(result.message);
      setIsDeleting(false);
    }
  }

  if (list.state.status === 'error') {
    return (
      <div className="list-message" role="alert">
        <p className="list-message__text">{list.state.message}</p>
        <div className="list-message__actions">
          <Button variant="secondary" onPress={list.retry}>
            Try again
          </Button>
          <NextLink
            className="button button--md button--ghost"
            href={routes.library}
          >
            Back to Library
          </NextLink>
        </div>
      </div>
    );
  }

  const total = summary?.trackCount ?? songs.length;
  return (
    <>
      <LibraryHeader
        cover={
          <PlaylistCover coverUrls={summary?.coverUrls ?? []} size="large" />
        }
        kind="Playlist"
        name={summary?.name ?? ' '}
        meta={metaOf(summary)}
        actions={
          <>
            <PlayShuffleButtons songs={songs} />
            <Dropdown>
              <Dropdown.Trigger
                className="button button--md button--icon-only button--secondary"
                aria-label="Playlist options"
              >
                <Icon name="more" />
              </Dropdown.Trigger>
              <Dropdown.Popover placement="bottom start">
                <Dropdown.Menu
                  onAction={(key) => {
                    if (key === 'rename') {
                      setIsRenaming(true);
                    } else if (key === 'delete') {
                      setIsDeleting(true);
                    }
                  }}
                >
                  <Dropdown.Item id="rename" textValue="Rename">
                    Rename
                  </Dropdown.Item>
                  <Dropdown.Item id="delete" textValue="Delete">
                    Delete
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </>
        }
      />
      <TrackListView
        list={list}
        label={summary === undefined ? 'Playlist' : `Songs in ${summary.name}`}
        emptyMessage="No songs yet. Add some from search, using the … menu on a song."
        renderRow={(song, index, playback) => (
          <SongRow
            key={song.id}
            song={song}
            index={index}
            playback={playback}
            inPlaylist={{
              onRemove: () => {
                remove(song.id);
              },
              onMove: (target) => {
                move(song.id, index, target);
              },
              canMoveUp: index > 0,
              canMoveDown: index < total - 1,
            }}
          />
        )}
      />
      <PlaylistNameDialog
        isOpen={isRenaming}
        onOpenChange={setIsRenaming}
        heading="Rename playlist"
        confirmLabel="Save"
        initialName={summary?.name ?? ''}
        onSubmit={async (name) => {
          const result = await playlists.rename(playlistId, name);
          if (result.kind === 'failed') {
            return result.message;
          }
          setSummary(result.playlist);
          return undefined;
        }}
      />
      <DeletePlaylistDialog
        isOpen={isDeleting}
        onOpenChange={setIsDeleting}
        playlistName={summary?.name ?? ''}
        songCount={total}
        isPending={deletePending}
        onConfirm={() => {
          void confirmDelete();
        }}
      />
    </>
  );
}
