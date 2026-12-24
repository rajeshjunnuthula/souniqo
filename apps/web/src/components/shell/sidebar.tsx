'use client';

import { Button } from '@heroui/react';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactElement } from 'react';
import { playlistHref, routes } from '@/lib/routes';
import { PlaylistCover } from '../library/playlistCover';
import { usePlaylistsState } from '../library/libraryProvider';
import { NewPlaylistDialog } from '../library/newPlaylistDialog';
import { useAuth } from '../auth/authProvider';
import { Icon, type IconName } from '../icons/icon';

interface NavItem {
  label: string;
  href: string;
  icon: IconName;
  /** Other addresses that count as being on this page. */
  alsoActiveOn?: readonly string[];
  /** Only shown in the bottom bar on phones (on larger screens the sidebar has its own Library section). */
  phoneOnly?: boolean;
}

/** The places a member can go. A new page is a new row. */
export const navItems: readonly NavItem[] = [
  { label: 'Home', href: routes.home, icon: 'home' },
  { label: 'Search', href: routes.search, icon: 'search' },
  {
    label: 'Library',
    href: routes.library,
    icon: 'library',
    alsoActiveOn: ['/playlists'],
    phoneOnly: true,
  },
];

/** The page's link is highlighted when you are on it. Home matches only exactly; others also match their sub-pages. */
export function isActive(
  pathname: string,
  href: string,
  alsoActiveOn: readonly string[] = [],
): boolean {
  if (href === routes.home) {
    return pathname === href;
  }
  return [href, ...alsoActiveOn].some((prefix) => pathname.startsWith(prefix));
}

type LogoutState = 'idle' | 'pending' | 'failed';

function SidebarAccount(): ReactElement | null {
  const { state, logout } = useAuth();
  const [logoutState, setLogoutState] = useState<LogoutState>('idle');
  if (state.status !== 'authenticated') {
    return null;
  }
  return (
    <div className="sidebar__account">
      <span className="sidebar__avatar" aria-hidden="true">
        {state.user.displayName.slice(0, 1).toUpperCase()}
      </span>
      <span className="sidebar__name">{state.user.displayName}</span>
      <Button
        size="sm"
        variant="ghost"
        isPending={logoutState === 'pending'}
        onPress={() => {
          setLogoutState('pending');
          logout().catch(() => {
            setLogoutState('failed');
          });
        }}
      >
        Log out
      </Button>
      {logoutState === 'failed' ? (
        <span className="sidebar__error" role="alert">
          Could not log out.
        </span>
      ) : null}
    </div>
  );
}

/** Liked Songs, Recently Played and the playlists, under the main pages (hidden on phones, which have the Library page). */
function SidebarLibrary(): ReactElement {
  const pathname = usePathname();
  const state = usePlaylistsState();
  const [isNewOpen, setIsNewOpen] = useState(false);
  return (
    <div className="library">
      <h2 className="library__title">Library</h2>
      <nav className="library__nav" aria-label="Library">
        <NextLink
          className="sidebar__link"
          href={routes.likedSongs}
          aria-current={pathname === routes.likedSongs ? 'page' : undefined}
        >
          <Icon name="heart" />
          <span>Liked Songs</span>
        </NextLink>
        <NextLink
          className="sidebar__link"
          href={routes.recentlyPlayed}
          aria-current={pathname === routes.recentlyPlayed ? 'page' : undefined}
        >
          <Icon name="clock" />
          <span>Recently Played</span>
        </NextLink>
      </nav>
      <div className="library__header">
        <h2 className="library__title">Playlists</h2>
        <button
          type="button"
          className="library__add"
          aria-label="New playlist"
          onClick={() => {
            setIsNewOpen(true);
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      <nav className="library__nav library__nav--scroll" aria-label="Playlists">
        {state.status === 'ready'
          ? state.playlists.map((playlist) => (
              <NextLink
                key={playlist.id}
                className="sidebar__link sidebar__link--playlist"
                href={playlistHref(playlist.id)}
                aria-current={
                  pathname === playlistHref(playlist.id) ? 'page' : undefined
                }
              >
                <span className="mini-cover">
                  <PlaylistCover coverUrls={playlist.coverUrls} size="small" />
                </span>
                <span className="library__name">{playlist.name}</span>
              </NextLink>
            ))
          : null}
      </nav>
      <NewPlaylistDialog isOpen={isNewOpen} onOpenChange={setIsNewOpen} />
    </div>
  );
}

/** The left column: brand, the pages, and who is signed in. On phones the pages move to a bar at the bottom. */
export function Sidebar(): ReactElement {
  const pathname = usePathname();
  return (
    <aside className="sidebar">
      <NextLink className="sidebar__brand" href={routes.home}>
        SOUNIQO
      </NextLink>
      <nav className="sidebar__nav" aria-label="Main">
        {navItems.map((item) => (
          <NextLink
            key={item.href}
            className={`sidebar__link${item.phoneOnly === true ? ' sidebar__link--tab' : ''}`}
            href={item.href}
            aria-current={
              isActive(pathname, item.href, item.alsoActiveOn)
                ? 'page'
                : undefined
            }
          >
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </NextLink>
        ))}
      </nav>
      <SidebarLibrary />
      <SidebarAccount />
    </aside>
  );
}
