import type { ReactElement, ReactNode } from 'react';

/** A titled section for a row of cards (a `shelf__scroller` list, or a message in its place). */
export function TrackShelf({
  title,
  action,
  children,
}: {
  title: string;
  /** Something to the right of the title, for example the genre picker. */
  action?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <section className="shelf" aria-label={title}>
      <header className="shelf__header">
        <h2 className="shelf__title">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}
