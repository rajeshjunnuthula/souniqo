import { Module, type DynamicModule } from '@nestjs/common';
import type { Env } from './env.js';
import { HealthModule } from './health/healthModule.js';
import { InfraModule } from './infra/infraModule.js';

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [InfraModule.forRoot(env), HealthModule],
    };
  }
}
