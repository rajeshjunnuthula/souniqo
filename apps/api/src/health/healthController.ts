import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { HealthLive, HealthReady } from '@souniqo/contracts';
import { RawBodyException } from '../common/apiException.js';
import { Public, SkipEnvelope } from '../common/decorators.js';
import { HealthService } from './healthService.js';

// Health checks are for load balancers and scripts: public, and not wrapped in { data, meta }.
// Monitors poll these often and must never be told to slow down.
@SkipThrottle()
@Public()
@SkipEnvelope()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** Liveness: the process is running. Never touches dependencies. */
  @Get('live')
  live(): HealthLive {
    return { status: 'ok' };
  }

  /** Readiness: Postgres and Redis are reachable. Answers 503 when they are not. */
  @Get('ready')
  async ready(): Promise<HealthReady> {
    const result = await this.health.ready();
    if (result.status !== 'ok') {
      throw new RawBodyException(result, 503);
    }
    return result;
  }
}
