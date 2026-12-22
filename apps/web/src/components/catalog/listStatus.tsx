import { Button, Skeleton } from '@heroui/react';
import type { ReactElement } from 'react';

const skeletonCount = 8;
const placeholders = Array.from(
  { length: skeletonCount },
  (_unused, index) => index,
);

/** Grey shapes where the cards will be, so the page does not jump when they arrive. */
export function CardSkeletons(): ReactElement {
  return (
    <ul className="shelf__scroller" aria-busy="true" aria-label="Loading">
      {placeholders.map((index) => (
        <li key={index} className="skeleton-card">
          <Skeleton className="skeleton-cover" />
          <Skeleton className="skeleton-line" />
          <Skeleton className="skeleton-line skeleton-line--short" />
        </li>
      ))}
    </ul>
  );
}

/** Grey shapes where the rows will be. */
export function RowSkeletons(): ReactElement {
  return (
    <ul className="track-list" aria-busy="true" aria-label="Loading">
      {placeholders.map((index) => (
        <li key={index} className="skeleton-row">
          <Skeleton className="skeleton-row__cover" />
          <span className="skeleton-row__text">
            <Skeleton className="skeleton-line" />
            <Skeleton className="skeleton-line skeleton-line--short" />
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface ListMessageProps {
  message: string;
  /** The button's words, when there is something to try again. */
  actionLabel?: string;
  onAction?: () => void;
  /** A problem is announced to screen readers at once; a plain notice is not. */
  isProblem: boolean;
}

/** A message in place of a list: nothing found, or something went wrong. */
export function ListMessage({
  message,
  actionLabel,
  onAction,
  isProblem,
}: ListMessageProps): ReactElement {
  return (
    <div className="list-message" role={isProblem ? 'alert' : 'status'}>
      <p className="list-message__text">{message}</p>
      {actionLabel !== undefined && onAction !== undefined ? (
        <Button variant="secondary" onPress={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
