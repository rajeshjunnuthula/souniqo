import { Controller, Get } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Recommendations } from '@souniqo/contracts';
import type { AuthContext } from '../auth/authTypes.js';
import { CurrentUser } from '../auth/currentUser.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import { RecommendationService } from './recommendationService.js';

/** Songs picked for the signed-in person. The user always comes from the login. */
@Controller('v1/me/recommendations')
export class RecommendationController {
  constructor(private readonly recommendations: RecommendationService) {}

  @Throttle({ default: rateLimits.recommendations })
  @Get()
  list(@CurrentUser() auth: AuthContext): Promise<Recommendations> {
    return this.recommendations.forUser(auth.userId);
  }
}
