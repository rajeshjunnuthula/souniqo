import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { LibraryPage } from '@/components/library/libraryPage';

export const metadata: Metadata = { title: 'Library · SOUNIQO' };

export default function library(): ReactElement {
  return <LibraryPage />;
}
