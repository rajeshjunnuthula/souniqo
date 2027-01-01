import { useId, type ReactElement } from 'react';
import { searchModes, type SearchMode } from '@/lib/catalog/searchMode';

/** Two choices under the search field: the usual search, or a sentence for the AI. */
export function SearchModePicker({
  mode,
  onChange,
}: {
  mode: SearchMode;
  onChange: (mode: SearchMode) => void;
}): ReactElement {
  const groupName = useId();
  return (
    <fieldset className="search-modes">
      <legend className="visually-hidden">How to search</legend>
      {searchModes.map((info) => (
        <label key={info.mode} className="search-modes__choice">
          <input
            type="radio"
            className="search-modes__input"
            name={groupName}
            checked={info.mode === mode}
            onChange={() => {
              onChange(info.mode);
            }}
          />
          {info.label}
        </label>
      ))}
    </fieldset>
  );
}
