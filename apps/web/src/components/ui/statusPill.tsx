import type { ReactNode } from 'react';

export type StatusTone = 'success' | 'warning' | 'danger';

interface StatusPillProps {
  tone: StatusTone;
  children: ReactNode;
}

/** A small rounded label with a colored dot, for showing a state. Styles: styles/components.css */
export function StatusPill({ tone, children }: StatusPillProps) {
  return (
    <p className={`status-pill status-pill--${tone}`} role="status">
      <span className="status-pill__dot" aria-hidden="true" />
      {children}
    </p>
  );
}
