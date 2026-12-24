'use client';

import type { Track } from '@souniqo/contracts';
import type { ReactElement } from 'react';
import type { TrackPlayback } from '../catalog/usePlayTrack';
import { TrackRow } from '../music/trackRow';
import { LikeButton } from './likeButton';
import { TrackMenu, type PlaylistContext } from './trackMenu';

/** A catalog song, or a library song (which also says whether it can still be played). */
export type Song = Track & { isAvailable?: boolean };

export interface SongRowProps {
  song: Song;
  /** Where it is in the list, from 0. */
  index: number;
  playback: TrackPlayback;
  /** Words for the grey column in place of the genre. */
  extra?: string | undefined;
  inPlaylist?: PlaylistContext | undefined;
}

/** One line of a song list with everything the library adds: a heart, a "…" menu, and a greyed-out look if taken down. */
export function SongRow({
  song,
  index,
  playback,
  extra,
  inPlaylist,
}: SongRowProps): ReactElement {
  return (
    <TrackRow
      track={song}
      position={index + 1}
      isCurrent={playback.isCurrent(song)}
      isPlaying={playback.isPlaying}
      onPlay={playback.play}
      isAvailable={song.isAvailable ?? true}
      extra={extra}
      heart={<LikeButton trackId={song.id} title={song.title} />}
      menu={<TrackMenu track={song} inPlaylist={inPlaylist} />}
    />
  );
}
