import type { ReactElement, ReactNode } from 'react';
import { Sidebar } from './sidebar';

/**
 * The frame around every page a member sees: sidebar on the left, the player along the top,
 * the page below it. On phones the sidebar becomes a bar of links at the bottom.
 */
export function AppShell({
  player,
  children,
}: {
  player: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="app-shell">
      <Sidebar />
      <div className="app-shell__body">
        {player}
        <main className="app-shell__main">{children}</main>
      </div>
    </div>
  );
}
