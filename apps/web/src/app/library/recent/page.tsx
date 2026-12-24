import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { RecentlyPlayedPage } from '@/components/library/recentlyPlayedPage';

export const metadata: Metadata = { title: 'Recently Played · SOUNIQO' };

export default function recent(): ReactElement {
  return <RecentlyPlayedPage />;
}
