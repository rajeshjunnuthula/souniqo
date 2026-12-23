import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  libraryPageQuerySchema,
  likedTrackParamSchema,
  likeStatusQuerySchema,
  type LibraryPageQuery,
  type LibraryTrackPage,
  type LikedTrackParam,
  type LikeStatus,
  type LikeStatusQuery,
} from '@souniqo/contracts';
import type { AuthContext } from '../auth/authTypes.js';
import { CurrentUser } from '../auth/currentUser.js';
import { ZodValidationPipe } from '../common/zodValidationPipe.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import { LikesService } from './likesService.js';

/** The signed-in person's liked songs. Nothing here takes a user id: it always comes from the login. */
@Controller('v1/me/likes')
export class LikesController {
  constructor(private readonly likes: LikesService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(libraryPageQuerySchema))
    query: LibraryPageQuery,
    @CurrentUser() auth: AuthContext,
  ): Promise<LibraryTrackPage> {
    return this.likes.list(auth.userId, query);
  }

  @Get('status')
  status(
    @Query(new ZodValidationPipe(likeStatusQuerySchema))
    query: LikeStatusQuery,
    @CurrentUser() auth: AuthContext,
  ): Promise<LikeStatus> {
    return this.likes.status(auth.userId, query.trackIds);
  }

  @Throttle({ default: rateLimits.likesWrite })
  @Put(':trackId')
  @HttpCode(204)
  async like(
    @Param(new ZodValidationPipe(likedTrackParamSchema))
    params: LikedTrackParam,
    @CurrentUser() auth: AuthContext,
  ): Promise<void> {
    await this.likes.like(auth.userId, params.trackId);
  }

  @Throttle({ default: rateLimits.likesWrite })
  @Delete(':trackId')
  @HttpCode(204)
  async unlike(
    @Param(new ZodValidationPipe(likedTrackParamSchema))
    params: LikedTrackParam,
    @CurrentUser() auth: AuthContext,
  ): Promise<void> {
    await this.likes.unlike(auth.userId, params.trackId);
  }
}
