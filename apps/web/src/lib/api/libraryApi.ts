import {
  addPlaylistTrackResponseSchema,
  historyPageResponseSchema,
  libraryTrackPageResponseSchema,
  likeStatusResponseSchema,
  playlistDetailResponseSchema,
  playlistResponseSchema,
  playlistsResponseSchema,
  type AddPlaylistTrackResponse,
  type HistoryPage,
  type LibraryPageQuery,
  type LibraryTrackPage,
  type PlaylistDetail,
  type PlaylistSummary,
} from '@souniqo/contracts';
import type { CallOptions, Transport } from './apiTransport';
import {
  apiPaths,
  likePath,
  playlistPath,
  playlistPositionPath,
  playlistTrackPath,
  playlistTracksPath,
} from './apiPaths';

/** `?a=1&b=2` for the values that are set, or an empty string when none are. */
function query(params: Readonly<Record<string, string | undefined>>): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) {
      search.set(name, value);
    }
  }
  const text = search.toString();
  return text === '' ? '' : `?${text}`;
}

/** The library: likes, recently played and playlists. */
export interface LibraryApi {
  likeTrack(trackId: string, options?: CallOptions): Promise<void>;
  unlikeTrack(trackId: string, options?: CallOptions): Promise<void>;
  likedTracks(
    input?: LibraryPageQuery,
    options?: CallOptions,
  ): Promise<LibraryTrackPage>;
  /** Which of these songs (at most 50) are liked. */
  likeStatus(
    trackIds: readonly string[],
    options?: CallOptions,
  ): Promise<string[]>;
  /** Notes that a song started playing. */
  recordPlay(trackId: string, options?: CallOptions): Promise<void>;
  recentlyPlayed(
    input?: LibraryPageQuery,
    options?: CallOptions,
  ): Promise<HistoryPage>;
  playlists(options?: CallOptions): Promise<PlaylistSummary[]>;
  createPlaylist(name: string, options?: CallOptions): Promise<PlaylistSummary>;
  playlist(
    playlistId: string,
    input?: LibraryPageQuery,
    options?: CallOptions,
  ): Promise<PlaylistDetail>;
  renamePlaylist(
    playlistId: string,
    name: string,
    options?: CallOptions,
  ): Promise<PlaylistSummary>;
  deletePlaylist(playlistId: string, options?: CallOptions): Promise<void>;
  addToPlaylist(
    playlistId: string,
    trackId: string,
    options?: CallOptions,
  ): Promise<AddPlaylistTrackResponse['data']>;
  removeFromPlaylist(
    playlistId: string,
    trackId: string,
    options?: CallOptions,
  ): Promise<void>;
  moveInPlaylist(
    playlistId: string,
    trackId: string,
    position: number,
    options?: CallOptions,
  ): Promise<PlaylistSummary>;
}

/** The library calls, built on a transport that already handles login, renewal and errors. */
export function libraryApi(transport: Transport): LibraryApi {
  const { send, parse, finish } = transport;
  const signalOf = (options: CallOptions | undefined) => ({
    signal: options?.signal,
  });

  return {
    likeTrack: async (trackId, options) => {
      await finish(await send('PUT', likePath(trackId), signalOf(options)));
    },
    unlikeTrack: async (trackId, options) => {
      await finish(await send('DELETE', likePath(trackId), signalOf(options)));
    },
    likedTracks: async (input = {}, options) =>
      (
        await parse(
          await send(
            'GET',
            `${apiPaths.likes}${query({ cursor: input.cursor })}`,
            signalOf(options),
          ),
          libraryTrackPageResponseSchema,
        )
      ).data,
    likeStatus: async (trackIds, options) =>
      (
        await parse(
          await send(
            'GET',
            `${apiPaths.likeStatus}${query({ trackIds: trackIds.join(',') })}`,
            signalOf(options),
          ),
          likeStatusResponseSchema,
        )
      ).data.likedTrackIds,
    recordPlay: async (trackId, options) => {
      await finish(
        await send('POST', apiPaths.history, {
          ...signalOf(options),
          body: { trackId },
        }),
      );
    },
    recentlyPlayed: async (input = {}, options) =>
      (
        await parse(
          await send(
            'GET',
            `${apiPaths.history}${query({ cursor: input.cursor })}`,
            signalOf(options),
          ),
          historyPageResponseSchema,
        )
      ).data,
    playlists: async (options) =>
      (
        await parse(
          await send('GET', apiPaths.playlists, signalOf(options)),
          playlistsResponseSchema,
        )
      ).data.playlists,
    createPlaylist: async (name, options) =>
      (
        await parse(
          await send('POST', apiPaths.playlists, {
            ...signalOf(options),
            body: { name },
          }),
          playlistResponseSchema,
        )
      ).data.playlist,
    playlist: async (playlistId, input = {}, options) =>
      (
        await parse(
          await send(
            'GET',
            `${playlistPath(playlistId)}${query({ cursor: input.cursor })}`,
            signalOf(options),
          ),
          playlistDetailResponseSchema,
        )
      ).data,
    renamePlaylist: async (playlistId, name, options) =>
      (
        await parse(
          await send('PATCH', playlistPath(playlistId), {
            ...signalOf(options),
            body: { name },
          }),
          playlistResponseSchema,
        )
      ).data.playlist,
    deletePlaylist: async (playlistId, options) => {
      await finish(
        await send('DELETE', playlistPath(playlistId), signalOf(options)),
      );
    },
    addToPlaylist: async (playlistId, trackId, options) =>
      (
        await parse(
          await send('POST', playlistTracksPath(playlistId), {
            ...signalOf(options),
            body: { trackId },
          }),
          addPlaylistTrackResponseSchema,
        )
      ).data,
    removeFromPlaylist: async (playlistId, trackId, options) => {
      await finish(
        await send(
          'DELETE',
          playlistTrackPath(playlistId, trackId),
          signalOf(options),
        ),
      );
    },
    moveInPlaylist: async (playlistId, trackId, position, options) =>
      (
        await parse(
          await send('PUT', playlistPositionPath(playlistId, trackId), {
            ...signalOf(options),
            body: { position },
          }),
          playlistResponseSchema,
        )
      ).data.playlist,
  };
}
