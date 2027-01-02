import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  aiSearchRequestSchema,
  type AiSearchRequest,
  type AiSearchResult,
} from '@souniqo/contracts';
import type { AuthContext } from '../auth/authTypes.js';
import { CurrentUser } from '../auth/currentUser.js';
import { searchLimiterToken } from '../catalog/catalogTokens.js';
import { ZodValidationPipe } from '../common/zodValidationPipe.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import type { UserRateLimiter } from '../rateLimit/userRateLimiter.js';
import { AiSearchService } from './aiSearchService.js';

/** Songs from a sentence, such as "calm piano for studying". */
@Controller('v1/ai')
export class AiSearchController {
  constructor(
    private readonly aiSearch: AiSearchService,
    @Inject(searchLimiterToken)
    private readonly searchLimiter: Pick<UserRateLimiter, 'check'>,
  ) {}

  /** A POST because it can use up one of the day's questions. Nothing is created, hence 200. */
  @Throttle({ default: rateLimits.aiSearch })
  @HttpCode(200)
  @Post('music-search')
  async search(
    @Body(new ZodValidationPipe(aiSearchRequestSchema)) body: AiSearchRequest,
    @CurrentUser() auth: AuthContext,
  ): Promise<AiSearchResult> {
    // Shared with normal search, so this is not a way around that limit.
    await this.searchLimiter.check(auth.userId);
    return this.aiSearch.search(auth.userId, body.text);
  }
}
