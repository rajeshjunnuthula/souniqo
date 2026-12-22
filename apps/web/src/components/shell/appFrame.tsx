'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { frameModeFor } from '@/lib/appFrame';
import { routes } from '@/lib/routes';
import { useAuth } from '../auth/authProvider';
import { PlayerBar } from '../player/playerBar';
import { AppShell } from './appShell';

function SendToLogin(): null {
  const router = useRouter();
  useEffect(() => {
    router.replace(routes.login);
  }, [router]);
  return null;
}

/**
 * Wraps every page: members get the sidebar and the player, visitors get the page on its own,
 * and a visitor who opens a members-only page is sent to log in.
 */
export function AppFrame({
  children,
}: {
  children: ReactNode;
}): ReactElement | null {
  const { state } = useAuth();
  const pathname = usePathname();
  switch (frameModeFor(pathname, state.status)) {
    case 'bare':
      return <>{children}</>;
    case 'shell':
      return <AppShell player={<PlayerBar />}>{children}</AppShell>;
    case 'waiting':
      return (
        <p className="frame-waiting" aria-busy="true">
          Loading…
        </p>
      );
    case 'toLogin':
      return <SendToLogin />;
  }
}
