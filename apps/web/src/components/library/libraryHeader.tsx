import type { ReactElement, ReactNode } from 'react';

/** The top of a library page: a big picture, what kind of thing it is, its name, a line of facts, and buttons. */
export function LibraryHeader({
  cover,
  kind,
  name,
  meta,
  actions,
}: {
  cover: ReactNode;
  kind: string;
  name: string;
  meta: string;
  actions: ReactNode;
}): ReactElement {
  return (
    <header className="playlist-head">
      {cover}
      <div className="playlist-head__text">
        <span className="playlist-head__kind">{kind}</span>
        <h1 className="playlist-head__name">{name}</h1>
        <span className="playlist-head__meta">{meta}</span>
        <div className="playlist-head__actions">{actions}</div>
      </div>
    </header>
  );
}
