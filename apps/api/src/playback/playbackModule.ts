import { Module } from '@nestjs/common';
import type { PrismaClient } from '@souniqo/database';
import { prismaToken } from '../infra/tokens.js';
import { PlaybackController } from './playbackController.js';
import { PlaybackService } from './playbackService.js';
import { PrismaPlaybackStore } from './playbackStore.js';

/** Playback events: what was listened to, counted once however often it is reported. */
@Module({
  controllers: [PlaybackController],
  providers: [
    {
      provide: PlaybackService,
      inject: [prismaToken],
      useFactory: (prisma: PrismaClient): PlaybackService =>
        new PlaybackService({
          store: new PrismaPlaybackStore(prisma),
          clock: () => Date.now(),
        }),
    },
  ],
})
export class PlaybackModule {}
