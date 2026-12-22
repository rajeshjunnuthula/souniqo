import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  loginRequestSchema,
  registerRequestSchema,
  type LoginRequest,
  type PublicUser,
  type RegisterRequest,
} from '@souniqo/contracts';
import type { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ApiException, notLoggedIn } from '../common/apiException.js';
import { Public } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zodValidationPipe.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import type { Env } from '../env.js';
import { envToken } from '../infra/tokens.js';
import {
  clearAuthCookies,
  cookieNames,
  setAuthCookies,
} from './authCookies.js';
import { AuthService } from './authService.js';
import type { AuthResult, RequestContext } from './authTypes.js';

@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(envToken) private readonly env: Env,
  ) {}

  @Public()
  @Throttle({ default: rateLimits.register })
  @Post('register')
  @HttpCode(201)
  async register(
    @Body(new ZodValidationPipe(registerRequestSchema)) body: RegisterRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: PublicUser }> {
    return this.startSession(
      res,
      await this.auth.register(body, this.contextOf(req)),
    );
  }

  @Public()
  @Throttle({ default: rateLimits.login })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginRequestSchema)) body: LoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: PublicUser }> {
    return this.startSession(
      res,
      await this.auth.login(body, this.contextOf(req)),
    );
  }

  @Public()
  @Throttle({ default: rateLimits.refresh })
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: PublicUser }> {
    const token = this.refreshTokenOf(req);
    if (token === undefined) {
      throw notLoggedIn();
    }
    try {
      return this.startSession(
        res,
        await this.auth.refresh(token, this.contextOf(req)),
      );
    } catch (error) {
      // A dead session: stop the browser from sending the dead token again.
      // (REFRESH_RETRY is a 409 and keeps the cookies: another tab just refreshed them.)
      if (error instanceof ApiException && error.getStatus() === 401) {
        clearAuthCookies(res, this.env);
      }
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(this.refreshTokenOf(req));
    clearAuthCookies(res, this.env);
  }

  /** Puts the new tokens in cookies and answers with the public user only. */
  private startSession(
    res: Response,
    result: AuthResult,
  ): { user: PublicUser } {
    setAuthCookies(res, this.env, result);
    return { user: result.user };
  }

  private refreshTokenOf(req: Request): string | undefined {
    const value: unknown = req.cookies?.[cookieNames(this.env).refresh];
    return typeof value === 'string' && value !== '' ? value : undefined;
  }

  private contextOf(req: Request): RequestContext {
    return { userAgent: req.get('user-agent') };
  }
}
