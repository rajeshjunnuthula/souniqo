import { Module } from '@nestjs/common';
import {
  maxPlaylistsPerUser,
  maxTracksPerPlaylist,
  playlistCoverCount,
} from '@souniqo/contracts';
import type { PrismaClient } from '@souniqo/database';
import { prismaToken } from '../infra/tokens.js';
import { HistoryController } from './historyController.js';
import { HistoryService } from './historyService.js';
import { PrismaHistoryStore } from './historyStore.js';
import { LikesController } from './likesController.js';
import { LikesService } from './likesService.js';
import { PrismaLikesStore } from './likesStore.js';
import { PlaylistsController } from './playlistsController.js';
import { PlaylistsService } from './playlistsService.js';
import { PrismaPlaylistsStore } from './playlistsStore.js';

const clock = (): number => Date.now();

/** Likes, recently played and playlists. */
@Module({
  controllers: [LikesController, HistoryController, PlaylistsController],
  providers: [
    {
      provide: LikesService,
      inject: [prismaToken],
      useFactory: (prisma: PrismaClient): LikesService =>
        new LikesService({ store: new PrismaLikesStore(prisma), clock }),
    },
    {
      provide: PlaylistsService,
      inject: [prismaToken],
      useFactory: (prisma: PrismaClient): PlaylistsService =>
        new PlaylistsService({
          store: new PrismaPlaylistsStore(
            prisma,
            {
              maxPlaylists: maxPlaylistsPerUser,
              maxTracks: maxTracksPerPlaylist,
            },
            playlistCoverCount,
          ),
          clock,
        }),
    },
    {
      provide: HistoryService,
      inject: [prismaToken],
      useFactory: (prisma: PrismaClient): HistoryService =>
        new HistoryService({ store: new PrismaHistoryStore(prisma), clock }),
    },
  ],
})
export class LibraryModule {}
