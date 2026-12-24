import { Body, Controller, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  playbackEventRequestSchema,
  type PlaybackEventRequest,
  type PlaybackEventResponse,
} from '@souniqo/contracts';
import type { Response } from 'express';
import type { AuthContext } from '../auth/authTypes.js';
import { CurrentUser } from '../auth/currentUser.js';
import { ZodValidationPipe } from '../common/zodValidationPipe.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import { PlaybackService } from './playbackService.js';

/** What the player reports about what it plays. */
@Controller('v1/playback')
export class PlaybackController {
  constructor(private readonly playback: PlaybackService) {}

  /** 201 when the event was new, 200 when it had been received before (nothing is counted twice). */
  @Throttle({ default: rateLimits.playbackEvents })
  @Post('events')
  async record(
    @Body(new ZodValidationPipe(playbackEventRequestSchema))
    body: PlaybackEventRequest,
    @CurrentUser() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PlaybackEventResponse['data']> {
    const result = await this.playback.record(auth.userId, body);
    res.status(result.duplicate ? 200 : 201);
    return result;
  }
}
