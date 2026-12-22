'use client';

import { SearchField } from '@heroui/react';
import { searchQueryMaxLength } from '@souniqo/contracts';
import { useRouter } from 'next/navigation';
import { useState, type ReactElement } from 'react';
import { parseSearchText } from '@/lib/catalog/searchText';
import { searchHref } from '@/lib/routes';

/** The search field. Enter runs the search (it opens the results page); it never searches while typing. */
export function SearchBox({
  initialText = '',
}: {
  initialText?: string;
}): ReactElement {
  const router = useRouter();
  const [text, setText] = useState(initialText);

  function submit(): void {
    const parsed = parseSearchText(text);
    if (parsed.kind === 'valid') {
      router.push(searchHref(parsed.text));
    }
  }

  return (
    <SearchField
      className="search-box"
      aria-label="Search songs and artists"
      value={text}
      onChange={setText}
      onSubmit={submit}
      onClear={() => {
        setText('');
      }}
    >
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input
          placeholder="Search songs and artists"
          maxLength={searchQueryMaxLength}
          enterKeyHint="search"
        />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );
}
