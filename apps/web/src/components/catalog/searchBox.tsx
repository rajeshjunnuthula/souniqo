'use client';

import { SearchField } from '@heroui/react';
import { useRouter } from 'next/navigation';
import { useId, useState, type ReactElement } from 'react';
import {
  infoOf,
  moodPrivacyNote,
  type SearchMode,
} from '@/lib/catalog/searchMode';
import { parseSearchText } from '@/lib/catalog/searchText';
import { searchHref } from '@/lib/routes';
import { SearchModePicker } from './searchModePicker';

/** The search field. Enter runs the search (it opens the results page); it never searches while typing. */
export function SearchBox({
  initialText = '',
  initialMode = 'words',
}: {
  initialText?: string;
  initialMode?: SearchMode;
}): ReactElement {
  const router = useRouter();
  const [text, setText] = useState(initialText);
  const [mode, setMode] = useState(initialMode);
  const noteId = useId();
  const { label, placeholder, maxLength } = infoOf(mode);

  function submit(): void {
    // Too long (typed in the other mode) still goes to the results page, which says so.
    if (parseSearchText(text, maxLength).kind !== 'empty') {
      router.push(searchHref(text.trim(), mode));
    }
  }

  return (
    <div className="search-box">
      <SearchField
        aria-label={label}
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
            placeholder={placeholder}
            maxLength={maxLength}
            enterKeyHint="search"
            {...(mode === 'mood' ? { 'aria-describedby': noteId } : {})}
          />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      <SearchModePicker mode={mode} onChange={setMode} />
      {mode === 'mood' ? (
        <p id={noteId} className="search-box__note">
          {moodPrivacyNote}
        </p>
      ) : null}
    </div>
  );
}
