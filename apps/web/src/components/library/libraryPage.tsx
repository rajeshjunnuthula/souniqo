'use client';

import { Button } from '@heroui/react';
import NextLink from 'next/link';
import { useState, type ReactElement, type ReactNode } from 'react';
import { formatSongCount } from '@/lib/library/formatTime';
import { playlistHref, routes } from '@/lib/routes';
import { Icon, type IconName } from '../icons/icon';
import { ListMessage } from '../catalog/listStatus';
import { usePlaylists, usePlaylistsState } from './libraryProvider';
import { NewPlaylistDialog } from './newPlaylistDialog';
import { PlaylistCover } from './playlistCover';

function LibraryRow({
  href,
  cover,
  name,
  detail,
}: {
  href: string;
  cover: ReactNode;
  name: string;
  detail: string;
}): ReactElement {
  return (
    <li>
      <NextLink className="lib-row" href={href}>
        <span className="lib-row__cover">{cover}</span>
        <span className="lib-row__text">
          <span className="lib-row__name">{name}</span>
          <span className="lib-row__sub">{detail}</span>
        </span>
        <span className="lib-row__chev">
          <Icon name="chevronRight" />
        </span>
      </NextLink>
    </li>
  );
}

function SolidCover({ icon }: { icon: IconName }): ReactElement {
  return (
    <span className="mosaic mosaic--sm mosaic--solid">
      <Icon name={icon} />
    </span>
  );
}

/** The Library page (the way to Liked Songs, Recently Played and the playlists on a phone). */
export function LibraryPage(): ReactElement {
  const state = usePlaylistsState();
  const playlists = usePlaylists();
  const [isNewOpen, setIsNewOpen] = useState(false);
  return (
    <>
      <h1 className="page-title">Library</h1>
      <ul className="lib-list">
        <LibraryRow
          href={routes.likedSongs}
          cover={<SolidCover icon="heartFilled" />}
          name="Liked Songs"
          detail="Songs you liked"
        />
        <LibraryRow
          href={routes.recentlyPlayed}
          cover={<SolidCover icon="clock" />}
          name="Recently Played"
          detail="What you listened to lately"
        />
      </ul>
      <div className="library__header library__header--page">
        <h2 className="shelf__title">Playlists</h2>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => {
            setIsNewOpen(true);
          }}
        >
          <Icon name="plus" />
          New
        </Button>
      </div>
      {state.status === 'error' ? (
        <ListMessage
          isProblem
          message={state.message}
          actionLabel="Try again"
          onAction={() => {
            playlists.load();
          }}
        />
      ) : null}
      {state.status === 'ready' && state.playlists.length === 0 ? (
        <ListMessage
          isProblem={false}
          message="No playlists yet. Press New to make one."
        />
      ) : null}
      {state.status === 'ready' ? (
        <ul className="lib-list">
          {state.playlists.map((playlist) => (
            <LibraryRow
              key={playlist.id}
              href={playlistHref(playlist.id)}
              cover={
                <PlaylistCover coverUrls={playlist.coverUrls} size="small" />
              }
              name={playlist.name}
              detail={formatSongCount(playlist.trackCount)}
            />
          ))}
        </ul>
      ) : null}
      <NewPlaylistDialog isOpen={isNewOpen} onOpenChange={setIsNewOpen} />
    </>
  );
}
