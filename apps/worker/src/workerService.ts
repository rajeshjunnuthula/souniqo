import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { redisToken } from './tokens.js';

interface RedisLike {
  ping(): Promise<unknown>;
  quit(): Promise<unknown>;
}

/**
 * Phase 1: proves the worker boots and can reach Redis. Queue processors
 * (BullMQ) are added in a later phase. The open Redis connection is also
 * what keeps this process alive.
 */
@Injectable()
export class WorkerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(WorkerService.name);

  constructor(@Inject(redisToken) private readonly redis: RedisLike) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.redis.ping();
    this.logger.log('Worker ready (Redis reachable, no queues registered yet)');
  }

  async onApplicationShutdown(signal?: string): Promise<void> {
    this.logger.log(
      `Shutting down${signal !== undefined ? ` (${signal})` : ''}`,
    );
    await this.redis.quit();
  }
}
