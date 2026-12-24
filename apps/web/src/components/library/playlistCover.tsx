import type { ReactElement } from 'react';
import { Icon } from '../icons/icon';

export type CoverSize = 'small' | 'large' | 'phone';

const sizeClass: Record<CoverSize, string> = {
  small: 'mosaic--sm',
  large: 'mosaic--xl',
  phone: 'mosaic--phone',
};

/**
 * A playlist's picture: its first song covers in a 2 by 2 grid. One cover fills the square; with
 * none, a grey note stands in. (The pictures are decoration, so they have no description.)
 */
export function PlaylistCover({
  coverUrls,
  size,
}: {
  coverUrls: readonly string[];
  size: CoverSize;
}): ReactElement {
  const shown = coverUrls.slice(0, 4);
  const only = shown.length === 1 ? shown[0] : undefined;
  return (
    <span
      className={`mosaic ${sizeClass[size]}${shown.length === 0 ? ' mosaic--empty' : ''}${only === undefined ? '' : ' mosaic--single'}`}
    >
      {shown.length === 0 ? <Icon name="musicNote" /> : null}
      {(only === undefined ? shown : [only]).map((url, index) => (
        <img
          key={`${url}-${index}`}
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      ))}
    </span>
  );
}
