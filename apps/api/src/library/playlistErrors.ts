import { maxPlaylistsPerUser, maxTracksPerPlaylist } from '@souniqo/contracts';
import { ApiException } from '../common/apiException.js';

/** Also what someone else's playlist looks like, so ids cannot be probed. */
export function playlistNotFound(): ApiException {
  return new ApiException(404, 'NOT_FOUND', 'Playlist not found.');
}

export function playlistLimitReached(): ApiException {
  return new ApiException(
    409,
    'LIMIT_REACHED',
    `You can have up to ${maxPlaylistsPerUser} playlists.`,
  );
}

export function playlistFull(): ApiException {
  return new ApiException(
    409,
    'LIMIT_REACHED',
    `A playlist can hold up to ${maxTracksPerPlaylist.toLocaleString('en-US')} songs.`,
  );
}

export function songNotInPlaylist(): ApiException {
  return new ApiException(
    404,
    'NOT_FOUND',
    'That song is not in this playlist.',
  );
}
