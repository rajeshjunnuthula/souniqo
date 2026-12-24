'use client';

import { Dropdown, toast } from '@heroui/react';
import type { Track } from '@souniqo/contracts';
import { useState, type ReactElement } from 'react';
import { Icon } from '../icons/icon';
import { usePlaylists, usePlaylistsState } from './libraryProvider';
import { PlaylistNameDialog } from './playlistDialogs';

export type MoveTarget = 'up' | 'down' | 'top';

/** What the menu offers when the song is shown inside one of the person's playlists. */
export interface PlaylistContext {
  onRemove: () => void;
  onMove: (target: MoveTarget) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export interface TrackMenuProps {
  track: Pick<Track, 'id' | 'title'>;
  inPlaylist?: PlaylistContext | undefined;
}

const addPrefix = 'add:';
const newPlaylistKey = 'new';
const retryKey = 'retry';

/** The "…" menu on a song: add it to a playlist, and (inside a playlist) remove it or move it. */
export function TrackMenu({ track, inPlaylist }: TrackMenuProps): ReactElement {
  const playlists = usePlaylists();
  const state = usePlaylistsState();
  const [isNewOpen, setIsNewOpen] = useState(false);

  async function addTo(
    playlistId: string,
    playlistName: string,
  ): Promise<void> {
    const result = await playlists.addTrack(playlistId, track.id);
    switch (result.kind) {
      case 'added':
        toast.success(`Added to ${playlistName}`);
        return;
      case 'alreadyThere':
        toast(`Already in ${playlistName}`);
        return;
      case 'failed':
        toast.danger(result.message);
    }
  }

  function chooseFromPlaylists(key: string | number): void {
    if (key === newPlaylistKey) {
      setIsNewOpen(true);
    } else if (key === retryKey) {
      playlists.load();
    } else if (typeof key === 'string' && key.startsWith(addPrefix)) {
      const id = key.slice(addPrefix.length);
      const found =
        state.status === 'ready'
          ? state.playlists.find((item) => item.id === id)
          : undefined;
      if (found !== undefined) {
        void addTo(found.id, found.name);
      }
    }
  }

  function chooseHere(key: string | number): void {
    if (inPlaylist === undefined) {
      return;
    }
    switch (key) {
      case 'remove':
        inPlaylist.onRemove();
        return;
      case 'up':
      case 'down':
      case 'top':
        inPlaylist.onMove(key);
        return;
    }
  }

  /** Makes the playlist, then puts the song in it. Resolves to a problem to show, or nothing. */
  async function createAndAdd(name: string): Promise<string | undefined> {
    const created = await playlists.create(name);
    if (created.kind === 'failed') {
      return created.message;
    }
    await addTo(created.playlist.id, created.playlist.name);
    return undefined;
  }

  const disabledHere = [
    ...(inPlaylist?.canMoveUp === false ? ['up', 'top'] : []),
    ...(inPlaylist?.canMoveDown === false ? ['down'] : []),
  ];

  return (
    <>
      <Dropdown>
        <Dropdown.Trigger
          className="row-more"
          aria-label={`More options for ${track.title}`}
        >
          <Icon name="more" />
        </Dropdown.Trigger>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu onAction={chooseHere} disabledKeys={disabledHere}>
            <Dropdown.SubmenuTrigger>
              <Dropdown.Item id="addToPlaylist" textValue="Add to playlist">
                <span className="menu-label">Add to playlist</span>
                <Icon name="chevronRight" />
              </Dropdown.Item>
              <Dropdown.Popover>
                <Dropdown.Menu onAction={chooseFromPlaylists}>
                  <Dropdown.Item id={newPlaylistKey} textValue="New playlist">
                    New playlist…
                  </Dropdown.Item>
                  {state.status === 'ready' ? (
                    state.playlists.map((item) => (
                      <Dropdown.Item
                        key={item.id}
                        id={`${addPrefix}${item.id}`}
                        textValue={item.name}
                      >
                        {item.name}
                      </Dropdown.Item>
                    ))
                  ) : state.status === 'error' ? (
                    <Dropdown.Item id={retryKey} textValue="Try again">
                      Couldn’t load your playlists. Try again.
                    </Dropdown.Item>
                  ) : (
                    <Dropdown.Item id="loading" isDisabled textValue="Loading">
                      Loading your playlists…
                    </Dropdown.Item>
                  )}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown.SubmenuTrigger>
            {inPlaylist === undefined ? null : (
              <Dropdown.Item id="remove" textValue="Remove from this playlist">
                Remove from this playlist
              </Dropdown.Item>
            )}
            {inPlaylist === undefined ? null : (
              <Dropdown.Item id="up" textValue="Move up">
                Move up
              </Dropdown.Item>
            )}
            {inPlaylist === undefined ? null : (
              <Dropdown.Item id="down" textValue="Move down">
                Move down
              </Dropdown.Item>
            )}
            {inPlaylist === undefined ? null : (
              <Dropdown.Item id="top" textValue="Move to top">
                Move to top
              </Dropdown.Item>
            )}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <PlaylistNameDialog
        isOpen={isNewOpen}
        onOpenChange={setIsNewOpen}
        heading="New playlist"
        confirmLabel="Create and add"
        onSubmit={createAndAdd}
      />
    </>
  );
}
