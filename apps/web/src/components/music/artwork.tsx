'use client';

import { useState, type ReactElement } from 'react';
import { Icon } from '../icons/icon';

interface ArtworkProps {
  /** The picture's address, or null when the track has none (a note is drawn instead). */
  url: string | null;
}

/**
 * A square cover picture. It always fills the box its parent gives it. Without a picture, or if the
 * picture fails to load, the grey note stays visible instead.
 */
export function Artwork({ url }: ArtworkProps): ReactElement {
  // Remembers which address failed, so a different picture later gets its own chance.
  const [failedUrl, setFailedUrl] = useState<string | undefined>(undefined);
  return (
    <span className="artwork">
      <span className="artwork__placeholder">
        <Icon name="musicNote" />
      </span>
      {url === null || url === failedUrl ? null : (
        // The picture is decoration next to the title, so it has no description of its own.
        // Audius serves covers from many hosts, so a plain tag is used instead of next/image.
        <img
          className="artwork__image"
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            setFailedUrl(url);
          }}
        />
      )}
    </span>
  );
}
