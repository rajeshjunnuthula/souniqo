'use client';

import { toast } from '@heroui/react';
import { useRouter } from 'next/navigation';
import type { ReactElement } from 'react';
import { playlistHref } from '@/lib/routes';
import { usePlaylists } from './libraryProvider';
import { PlaylistNameDialog } from './playlistDialogs';

/** "New playlist": asks for a name, creates it, and opens it. */
export function NewPlaylistDialog({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}): ReactElement {
  const playlists = usePlaylists();
  const router = useRouter();
  return (
    <PlaylistNameDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      heading="New playlist"
      confirmLabel="Create"
      onSubmit={async (name) => {
        const result = await playlists.create(name);
        if (result.kind === 'failed') {
          return result.message;
        }
        toast.success(`Created ${result.playlist.name}`);
        router.push(playlistHref(result.playlist.id));
        return undefined;
      }}
    />
  );
}
