import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  moodTracksQuerySchema,
  searchTracksQuerySchema,
  trackIdParamSchema,
  trendingTracksQuerySchema,
  type MoodTracksQuery,
  type SearchTracksQuery,
  type StreamLink,
  type TrackIdParam,
  type TrackPage,
  type TrendingTracksQuery,
} from '@souniqo/contracts';
import type { Track } from '@souniqo/contracts';
import type { AuthContext } from '../auth/authTypes.js';
import { CurrentUser } from '../auth/currentUser.js';
import { ZodValidationPipe } from '../common/zodValidationPipe.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import type { UserRateLimiter } from '../rateLimit/userRateLimiter.js';
import { CatalogService } from './catalogService.js';
import { searchLimiterToken } from './catalogTokens.js';

/**
 * The music catalog. Every route needs a login (the default for the whole API). The routes
 * only check the request and hand it to the service.
 */
@Controller('v1/tracks')
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    @Inject(searchLimiterToken)
    private readonly searchLimiter: UserRateLimiter,
  ) {}

  @Throttle({ default: rateLimits.catalogSearch })
  @Get('search')
  async search(
    @Query(new ZodValidationPipe(searchTracksQuerySchema))
    query: SearchTracksQuery,
    @CurrentUser() auth: AuthContext,
  ): Promise<TrackPage> {
    await this.searchLimiter.check(auth.userId);
    return this.catalog.search(query);
  }

  @Throttle({ default: rateLimits.catalogTrending })
  @Get('trending')
  trending(
    @Query(new ZodValidationPipe(trendingTracksQuerySchema))
    query: TrendingTracksQuery,
  ): Promise<TrackPage> {
    return this.catalog.trending(query);
  }

  /** Popular songs with a mood, such as "sad", whatever their titles say. */
  @Throttle({ default: rateLimits.catalogMood })
  @Get('mood')
  mood(
    @Query(new ZodValidationPipe(moodTracksQuerySchema))
    query: MoodTracksQuery,
  ): Promise<TrackPage> {
    return this.catalog.byMood(query);
  }

  @Throttle({ default: rateLimits.catalogTrack })
  @Get(':id')
  async track(
    @Param(new ZodValidationPipe(trackIdParamSchema)) params: TrackIdParam,
  ): Promise<{ track: Track }> {
    return { track: await this.catalog.getTrack(params.id) };
  }

  @Throttle({ default: rateLimits.catalogStream })
  @Get(':id/stream')
  stream(
    @Param(new ZodValidationPipe(trackIdParamSchema)) params: TrackIdParam,
  ): Promise<StreamLink> {
    return this.catalog.resolveStream(params.id);
  }
}
