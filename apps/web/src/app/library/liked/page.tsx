import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { LikedSongsPage } from '@/components/library/likedSongsPage';

export const metadata: Metadata = { title: 'Liked Songs · SOUNIQO' };

export default function liked(): ReactElement {
  return <LikedSongsPage />;
}
