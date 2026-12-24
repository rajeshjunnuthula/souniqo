import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { PlaylistRoute } from '@/components/library/playlistRoute';

export const metadata: Metadata = { title: 'Playlist · SOUNIQO' };

export default function playlist(): ReactElement {
  return <PlaylistRoute />;
}
