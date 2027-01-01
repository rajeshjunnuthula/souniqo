import { Controller, Get, Query } from '@nestjs/common';
import {
  libraryPageQuerySchema,
  type HistoryPage,
  type LibraryPageQuery,
} from '@souniqo/contracts';
import type { AuthContext } from '../auth/authTypes.js';
import { CurrentUser } from '../auth/currentUser.js';
import { ZodValidationPipe } from '../common/zodValidationPipe.js';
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
}
