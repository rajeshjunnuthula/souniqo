import { Inject, Injectable } from '@nestjs/common';
import type { DependencyStatus, HealthReady } from '@souniqo/contracts';
import { prismaToken, redisToken } from '../infra/tokens.js';

const probeTimeoutMs = 2000;

interface DatabaseProbe {
  $queryRaw(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<unknown>;
}

interface Pingable {
  ping(): Promise<unknown>;
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(prismaToken) private readonly database: DatabaseProbe,
    @Inject(redisToken) private readonly redis: Pingable,
  ) {}

  /** Checks every dependency needed to serve requests. Never throws. */
  async ready(): Promise<HealthReady> {
    const [postgres, redis] = await Promise.all([
      this.probe(() => this.database.$queryRaw`SELECT 1`),
      this.probe(() => this.redis.ping()),
    ]);
    return {
      status: postgres === 'up' && redis === 'up' ? 'ok' : 'unavailable',
      checks: { postgres, redis },
    };
  }

  private async probe(
    check: () => Promise<unknown>,
  ): Promise<DependencyStatus> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        check(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('probe timed out'));
          }, probeTimeoutMs);
        }),
      ]);
      return 'up';
    } catch {
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }
}
