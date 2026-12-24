'use client';

import { useParams } from 'next/navigation';
import type { ReactElement } from 'react';
import { PlaylistPage } from './playlistPage';

/** Reads the playlist's id from the address, and shows that playlist (a new one is loaded when the id changes). */
export function PlaylistRoute(): ReactElement | null {
  const { playlistId } = useParams<{ playlistId: string }>();
  return <PlaylistPage key={playlistId} playlistId={playlistId} />;
}
