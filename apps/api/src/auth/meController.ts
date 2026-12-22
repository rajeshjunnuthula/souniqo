import { Controller, Get } from '@nestjs/common';
import type { PublicUser } from '@souniqo/contracts';
import type { AuthContext } from './authTypes.js';
import { CurrentUser } from './currentUser.js';

@Controller('v1/me')
export class MeController {
  /** Who am I? Requires a valid session (the default for every route). */
  @Get()
  me(@CurrentUser() auth: AuthContext): { user: PublicUser } {
    return { user: auth.user };
  }
}
