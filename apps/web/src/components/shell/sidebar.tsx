'use client';

import { Button } from '@heroui/react';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactElement } from 'react';
import { routes } from '@/lib/routes';
import { useAuth } from '../auth/authProvider';
import { Icon, type IconName } from '../icons/icon';

interface NavItem {
  label: string;
  href: string;
  icon: IconName;
}

/** The places a member can go. A new page is a new row. */
export const navItems: readonly NavItem[] = [
  { label: 'Home', href: routes.home, icon: 'home' },
  { label: 'Search', href: routes.search, icon: 'search' },
];

/** The page's link is highlighted when you are on it. Home matches only exactly; others also match their sub-pages. */
export function isActive(pathname: string, href: string): boolean {
  return href === routes.home ? pathname === href : pathname.startsWith(href);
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
            className="sidebar__link"
            href={item.href}
            aria-current={isActive(pathname, item.href) ? 'page' : undefined}
          >
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </NextLink>
        ))}
      </nav>
      <SidebarAccount />
    </aside>
  );
}
