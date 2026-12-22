'use client';

import { ListBox, Select } from '@heroui/react';
import {
  trendingGenres,
  trendingGenreSchema,
  type TrendingGenre,
} from '@souniqo/contracts';
import type { ReactElement } from 'react';

const allGenresKey = 'all';

const options: readonly { id: string; label: string }[] = [
  { id: allGenresKey, label: 'All genres' },
  ...trendingGenres.map((genre) => ({ id: genre, label: genre })),
];

/** The genre a menu choice stands for, or undefined for "All genres" (and for anything unknown). */
export function genreFromKey(
  key: string | number | null,
): TrendingGenre | undefined {
  const parsed = trendingGenreSchema.safeParse(key);
  return parsed.success ? parsed.data : undefined;
}

export function keyFromGenre(genre: TrendingGenre | undefined): string {
  return genre ?? allGenresKey;
}

export interface GenreSelectProps {
  genre: TrendingGenre | undefined;
  onChange: (genre: TrendingGenre | undefined) => void;
}

/** Picks which genre "Trending now" shows. */
export function GenreSelect({
  genre,
  onChange,
}: GenreSelectProps): ReactElement {
  return (
    <Select
      className="genre-select"
      aria-label="Genre"
      selectedKey={keyFromGenre(genre)}
      onSelectionChange={(key) => {
        onChange(genreFromKey(key));
      }}
    >
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((option) => (
            <ListBox.Item
              key={option.id}
              id={option.id}
              textValue={option.label}
            >
              {option.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
