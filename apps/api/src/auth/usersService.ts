import { Inject, Injectable } from '@nestjs/common';
import type { PublicUser } from '@souniqo/contracts';
import { Prisma, type PrismaClient, type User } from '@souniqo/database';
import { ApiException } from '../common/apiException.js';
import { prismaToken } from '../infra/tokens.js';

@Injectable()
export class UsersService {
  constructor(@Inject(prismaToken) private readonly prisma: PrismaClient) {}

  findByEmail(emailNormalized: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { emailNormalized } });
  }

  /** The unique index decides who wins when two sign-ups race; the loser gets EMAIL_TAKEN. */
  async create(data: {
    emailNormalized: string;
    passwordHash: string;
    displayName: string;
  }): Promise<User> {
    try {
      return await this.prisma.user.create({ data });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ApiException(
          409,
          'EMAIL_TAKEN',
          'An account with this email already exists.',
        );
      }
      throw error;
    }
  }

  async updatePasswordHash(
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  }

  toPublicUser(
    user: Pick<User, 'id' | 'emailNormalized' | 'displayName'>,
  ): PublicUser {
    return {
      id: user.id,
      email: user.emailNormalized,
      displayName: user.displayName,
    };
  }
}
