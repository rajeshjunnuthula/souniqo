import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { requestIdMiddleware } from './common/requestIdMiddleware.js';
import type { Env } from './env.js';

/** Settings shared by the real server and by the tests, so tests exercise what production runs. */
export function configureApp(app: NestExpressApplication, env: Env): void {
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.disable('x-powered-by');

  app.use(requestIdMiddleware);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    // Every response is personal or live data: never let a browser or proxy cache it.
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(cookieParser());

  app.enableShutdownHooks();
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true });
}
