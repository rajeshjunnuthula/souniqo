import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PublicUser } from '@souniqo/contracts';
import {
  UserStatus,
  type Prisma,
  type PrismaClient,
  type User,
} from '@souniqo/database';
import { ApiException } from '../common/apiException.js';
import type { Env } from '../env.js';
import { envToken, prismaToken } from '../infra/tokens.js';
import { generateRefreshToken, hashRefreshToken } from './refreshTokens.js';

const dayMs = 24 * 60 * 60 * 1000;

export interface IssuedSession {
  sessionId: string;
  refreshToken: string;
}

export interface RotatedSession extends IssuedSession {
  user: User;
}

type SessionWriter = Pick<Prisma.TransactionClient, 'userSession'>;

/**
 * Refresh-token sessions. Each login starts a "family"; every refresh retires the token
 * that was used and issues a new one in the same family. Only SHA-256 hashes are stored.
 */
@Injectable()
export class SessionService {
  private readonly refreshTtlMs: number;
  private readonly graceMs: number;

  constructor(
    @Inject(prismaToken) private readonly prisma: PrismaClient,
    @Inject(envToken) env: Env,
  ) {
    this.refreshTtlMs = env.REFRESH_TOKEN_TTL_DAYS * dayMs;
    this.graceMs = env.REFRESH_GRACE_SECONDS * 1000;
  }

  /** Starts a new login: a new family with its first refresh token. */
  create(userId: string, userAgent?: string): Promise<IssuedSession> {
    return this.insert(this.prisma, {
      userId,
      familyId: randomUUID(),
      userAgent,
    });
  }

  /**
   * Exchanges a refresh token for a new one.
   *  - unknown, revoked or expired token: 401
   *  - token used again right after a rotation (multi-tab race): 409 REFRESH_RETRY, nothing revoked
   *  - token used again long after a rotation: assume theft and revoke the whole family
   */
  async rotate(
    refreshToken: string,
    userAgent?: string,
  ): Promise<RotatedSession> {
    const existing = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
      include: { user: true },
    });
    if (!existing) {
      throw new ApiException(401, 'UNAUTHENTICATED', 'You are not logged in.');
    }
    const now = new Date();
    if (existing.revokedAt) {
      throw new ApiException(
        401,
        'SESSION_REVOKED',
        'This session has ended. Log in again.',
      );
    }
    if (existing.rotatedAt) {
      if (now.getTime() - existing.rotatedAt.getTime() <= this.graceMs) {
        throw this.retry();
      }
      await this.revokeFamily(existing.familyId, now);
      throw new ApiException(
        401,
        'SESSION_REVOKED',
        'This session has ended. Log in again.',
      );
    }
    if (existing.expiresAt <= now) {
      throw new ApiException(
        401,
        'UNAUTHENTICATED',
        'Your session has expired. Log in again.',
      );
    }
    if (existing.user.status !== UserStatus.active) {
      await this.revokeFamily(existing.familyId, now);
      throw new ApiException(
        403,
        'ACCOUNT_DISABLED',
        'This account is disabled.',
      );
    }

    const issued = await this.prisma.$transaction(async (tx) => {
      // Guarded update: only one of several simultaneous refreshes can flip rotatedAt
      // from null. The others see count 0 and are told to retry.
      const claimed = await tx.userSession.updateMany({
        where: { id: existing.id, rotatedAt: null, revokedAt: null },
        data: { rotatedAt: now },
      });
      if (claimed.count === 0) {
        throw this.retry();
      }
      return this.insert(tx, {
        userId: existing.userId,
        familyId: existing.familyId,
        userAgent,
      });
    });
    return { ...issued, user: existing.user };
  }

  /** Ends the login that this refresh token belongs to (all tokens in its family). */
  async revokeByRefreshToken(refreshToken: string): Promise<void> {
    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
      select: { familyId: true },
    });
    if (session) {
      await this.revokeFamily(session.familyId, new Date());
    }
  }

  /**
   * Used on every protected request: the session must exist, not be revoked, and its
   * user must be active. Returns the user, or null. This is what makes logout instant.
   */
  async findActiveUser(
    sessionId: string,
    userId: string,
  ): Promise<PublicUser | null> {
    const session = await this.prisma.userSession.findFirst({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        user: { status: UserStatus.active },
      },
      select: {
        user: {
          select: { id: true, emailNormalized: true, displayName: true },
        },
      },
    });
    if (!session) {
      return null;
    }
    const { user } = session;
    return {
      id: user.id,
      email: user.emailNormalized,
      displayName: user.displayName,
    };
  }

  private revokeFamily(familyId: string, at: Date): Promise<unknown> {
    return this.prisma.userSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: at },
    });
  }

  private retry(): ApiException {
    return new ApiException(
      409,
      'REFRESH_RETRY',
      'The session was just refreshed. Retry once.',
    );
  }

  private async insert(
    db: SessionWriter,
    input: { userId: string; familyId: string; userAgent?: string | undefined },
  ): Promise<IssuedSession> {
    const refreshToken = generateRefreshToken();
    const session = await db.userSession.create({
      data: {
        userId: input.userId,
        familyId: input.familyId,
        userAgent: input.userAgent?.slice(0, 255) ?? null,
        refreshTokenHash: hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
      },
      select: { id: true },
    });
    return { sessionId: session.id, refreshToken };
  }
}
