import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import type { HealthLive, HealthReady } from '@souniqo/contracts';
import { HealthService } from './healthService.js';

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
      throw new ServiceUnavailableException(result);
    }
    return result;
  }
}
