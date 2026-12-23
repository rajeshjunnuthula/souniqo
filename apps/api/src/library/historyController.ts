import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  libraryPageQuerySchema,
  recordPlayRequestSchema,
  type HistoryPage,
  type LibraryPageQuery,
  type RecordPlayRequest,
} from '@souniqo/contracts';
import type { AuthContext } from '../auth/authTypes.js';
import { CurrentUser } from '../auth/currentUser.js';
import { ZodValidationPipe } from '../common/zodValidationPipe.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import { HistoryService } from './historyService.js';

/** What the signed-in person played lately. The user always comes from the login. */
@Controller('v1/me/history')
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(libraryPageQuerySchema))
    query: LibraryPageQuery,
    @CurrentUser() auth: AuthContext,
  ): Promise<HistoryPage> {
    return this.history.list(auth.userId, query);
  }

  @Throttle({ default: rateLimits.historyWrite })
  @Post()
  @HttpCode(204)
  async record(
    @Body(new ZodValidationPipe(recordPlayRequestSchema))
    body: RecordPlayRequest,
    @CurrentUser() auth: AuthContext,
  ): Promise<void> {
    await this.history.record(auth.userId, body.trackId);
  }
}
