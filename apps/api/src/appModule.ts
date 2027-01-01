import { Module, type DynamicModule } from '@nestjs/common';
import {
  APP_FILTER as appFilter,
  APP_GUARD as appGuard,
  APP_INTERCEPTOR as appInterceptor,
} from '@nestjs/core';
import { AiSearchModule } from './aiSearch/aiSearchModule.js';
import { AuthGuard } from './auth/authGuard.js';
import { AuthModule } from './auth/authModule.js';
import { CatalogModule } from './catalog/catalogModule.js';
import { ApiExceptionFilter } from './common/apiExceptionFilter.js';
import { OriginGuard } from './common/originGuard.js';
import { ResponseEnvelopeInterceptor } from './common/responseEnvelopeInterceptor.js';
import type { Env } from './env.js';
import { AppThrottlerGuard } from './rateLimit/appThrottlerGuard.js';
import { rateLimitModule } from './rateLimit/rateLimitModule.js';
import { HealthModule } from './health/healthModule.js';
import { LibraryModule } from './library/libraryModule.js';
import { PlaybackModule } from './playback/playbackModule.js';
import { RecommendationModule } from './recommendations/recommendationModule.js';
import { InfraModule } from './infra/infraModule.js';

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        InfraModule.forRoot(env),
        rateLimitModule(env),
        HealthModule,
        AuthModule,
        CatalogModule,
        LibraryModule,
        PlaybackModule,
        RecommendationModule,
        AiSearchModule,
      ],
      providers: [
        { provide: appFilter, useClass: ApiExceptionFilter },
        { provide: appInterceptor, useClass: ResponseEnvelopeInterceptor },
        // Order matters: reject foreign origins before looking at who is logged in.
        { provide: appGuard, useClass: OriginGuard },
        // Then limit by IP (cheaply, before any hashing or database work), then check the login.
        { provide: appGuard, useClass: AppThrottlerGuard },
        { provide: appGuard, useClass: AuthGuard },
      ],
    };
  }
}
