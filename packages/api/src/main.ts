import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import { verifyConnection, loadDbConfig, type Pool } from '@total-retest/db';
import { IS_TEST_HEADER, MAX_INGEST_BODY_BYTES, PROJECT_KEY_HEADER } from '@total-retest/shared';
import { AppModule } from './app.module';
import { AppConfig } from './config/app-config';
import { PG_POOL } from './db/db.module';
import { OriginAllowlistService } from './websites/origin-allowlist.service';

/**
 * rrweb DOM chunks are the largest thing we accept. The recorder keeps each
 * request well under this by measuring what it queues; this is the backstop.
 */
const MAX_BODY_SIZE = MAX_INGEST_BODY_BYTES;

async function bootstrap(): Promise<void> {
  const logger = new Logger('bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Nest's default logger, filtered by LOG_LEVEL.
    logger: logLevels(process.env.LOG_LEVEL),
  });

  const config = app.get(AppConfig);
  const allowlist = app.get(OriginAllowlistService);

  // Fail loudly at boot if the schema is missing, rather than at the first
  // query with a confusing "relation does not exist".
  await verifyConnection(app.get<Pool>(PG_POOL), loadDbConfig().schema);

  app.use(json({ limit: MAX_BODY_SIZE }));
  // No global ValidationPipe: validation is done per-route with ZodPipe, which
  // reuses the same schemas that define the wire format for the recorder and
  // runner. Registering Nest's pipe as well would pull in class-validator to do
  // a second, weaker pass over already-parsed data.
  app.enableShutdownHooks();

  /**
   * CORS is the first of three whitelist layers.
   *
   * A browser will not let a page read a cross-origin response unless the
   * server echoes its origin back, so refusing to echo an unlisted origin
   * stops an unauthorised site from recording — without the request ever
   * reaching a controller.
   *
   * It is not sufficient on its own, which is why IngestGuard re-checks: CORS
   * is enforced by the browser, and curl does not have one.
   */
  app.enableCors({
    origin: (origin, callback) => {
      // Same-origin requests, curl, and server-to-server calls send no Origin.
      // These are not subject to CORS at all; authentication still applies.
      if (!origin) return callback(null, true);

      // The dashboard itself, which is served from a different port.
      if (origin === config.publicWebUrl) return callback(null, true);

      allowlist
        .isAllowedForAnyWebsite(origin)
        .then((allowed) => {
          if (allowed) return callback(null, true);
          // Passing `false` omits the header entirely rather than sending a
          // rejection, which is what makes the browser block the read.
          logger.debug(`CORS refused for unlisted origin ${origin}`);
          callback(null, false);
        })
        .catch((error: unknown) => callback(error as Error, false));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', PROJECT_KEY_HEADER, IS_TEST_HEADER],
    maxAge: 600,
  });

  await app.listen(config.port, '0.0.0.0');
  logger.log(`API listening on port ${config.port}`);
  logger.log(`Notifications: ${config.notificationsEnabled ? 'via Apprise' : 'disabled'}`);
  logger.log(
    config.aiEnabled
      ? `AI triage: ${config.ai.model} via ${config.ai.baseUrl}`
      : 'AI triage: disabled (flow promotion is manual)',
  );
}

function logLevels(level: string | undefined) {
  const order = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
  const index = order.indexOf((level ?? 'log') as (typeof order)[number]);
  return order.slice(0, index === -1 ? 3 : index + 1) as unknown as ('error' | 'warn' | 'log')[];
}

void bootstrap();
