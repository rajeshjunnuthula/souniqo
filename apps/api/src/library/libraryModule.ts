import { Module } from '@nestjs/common';
import type { PrismaClient } from '@souniqo/database';
import { prismaToken } from '../infra/tokens.js';
import { HistoryController } from './historyController.js';
import { HistoryService } from './historyService.js';
import { PrismaHistoryStore } from './historyStore.js';
import { LikesController } from './likesController.js';
import { LikesService } from './likesService.js';
import { PrismaLikesStore } from './likesStore.js';

const clock = (): number => Date.now();

/** Likes and recently played. (Playlists join in slice 3c.) */
@Module({
  controllers: [LikesController, HistoryController],
  providers: [
    {
      provide: LikesService,
      inject: [prismaToken],
      useFactory: (prisma: PrismaClient): LikesService =>
        new LikesService({ store: new PrismaLikesStore(prisma), clock }),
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
