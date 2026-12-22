import type { Metadata } from 'next';
import { Suspense, type ReactElement } from 'react';
import { SearchResults } from '@/components/search/searchResults';

export const metadata: Metadata = { title: 'Search · SOUNIQO' };

// The page reads the address's ?q=, which needs a boundary while Next prepares the page.
export default function searchPage(): ReactElement {
  return (
    <Suspense fallback={null}>
      <SearchResults />
    </Suspense>
  );
}
