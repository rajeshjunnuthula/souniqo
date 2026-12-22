import { Injectable, Logger } from '@nestjs/common';
import type {
  LoginRequest,
  PublicUser,
  RegisterRequest,
} from '@souniqo/contracts';
import { UserStatus, type User } from '@souniqo/database';
import { ApiException } from '../common/apiException.js';
import type { AuthResult, RequestContext } from './authTypes.js';
import { PasswordService } from './passwordService.js';
import { SessionService } from './sessionService.js';
import { TokenService } from './tokenService.js';
import { UsersService } from './usersService.js';

const invalidCredentials = () =>
  new ApiException(
    401,
    'INVALID_CREDENTIALS',
    'Email or password is incorrect.',
  );

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
  ) {}

  async register(
    input: RegisterRequest,
    context: RequestContext,
  ): Promise<AuthResult> {
    // Cheap early exit so a known duplicate costs no hashing; the unique index still decides races.
    if (await this.users.findByEmail(input.email)) {
      throw new ApiException(
        409,
        'EMAIL_TAKEN',
        'An account with this email already exists.',
      );
    }
    const user = await this.users.create({
      emailNormalized: input.email,
      passwordHash: await this.passwords.hash(input.password),
      displayName: input.displayName,
    });
    return this.startSession(user, context);
  }

  async login(
    input: LoginRequest,
    context: RequestContext,
  ): Promise<AuthResult> {
    const user = await this.users.findByEmail(input.email);
    if (!user) {
      await this.passwords.verifyAgainstDummy(input.password);
      throw invalidCredentials();
    }
    if (!(await this.passwords.verify(user.passwordHash, input.password))) {
      throw invalidCredentials();
    }
    // Only someone who knows the password learns that the account is disabled.
    if (user.status !== UserStatus.active) {
      throw new ApiException(
        403,
        'ACCOUNT_DISABLED',
        'This account is disabled.',
      );
    }
    if (this.passwords.needsRehash(user.passwordHash)) {
      await this.upgradeHash(user.id, input.password);
    }
    return this.startSession(user, context);
  }

  async refresh(
    refreshToken: string,
    context: RequestContext,
  ): Promise<AuthResult> {
    const rotated = await this.sessions.rotate(refreshToken, context.userAgent);
    const accessToken = await this.tokens.signAccessToken({
      userId: rotated.user.id,
      sessionId: rotated.sessionId,
    });
    return {
      user: this.users.toPublicUser(rotated.user),
      accessToken,
      refreshToken: rotated.refreshToken,
    };
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (refreshToken !== undefined) {
      await this.sessions.revokeByRefreshToken(refreshToken);
    }
  }

  private async startSession(
    user: User,
    context: RequestContext,
  ): Promise<AuthResult> {
    const session = await this.sessions.create(user.id, context.userAgent);
    const accessToken = await this.tokens.signAccessToken({
      userId: user.id,
      sessionId: session.sessionId,
    });
    const publicUser: PublicUser = this.users.toPublicUser(user);
    return {
      user: publicUser,
      accessToken,
      refreshToken: session.refreshToken,
    };
  }

  /** Best effort: a failure here must never block a correct login. */
  private async upgradeHash(userId: string, password: string): Promise<void> {
    try {
      await this.users.updatePasswordHash(
        userId,
        await this.passwords.hash(password),
      );
    } catch (error) {
      this.logger.warn(`Could not upgrade the password hash: ${String(error)}`);
    }
  }
}
