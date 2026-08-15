import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppConfig } from './config/app-config';
import { DbModule } from './db/db.module';
import { AuthModule } from './auth/auth.module';
import { AuthGuard } from './auth/auth.guard';
import { WebsitesModule } from './websites/websites.module';
import { IngestModule } from './ingest/ingest.module';
import { SessionsModule } from './sessions/sessions.module';
import { FlowsModule } from './flows/flows.module';
import { RunsModule } from './runs/runs.module';
import { ResultsModule } from './results/results.module';
import { AiModule } from './ai/ai.module';
import { NotificationsModule } from './notifications/notifications.module';
import { HealthController } from './health/health.controller';

@Global()
@Module({
  providers: [{ provide: AppConfig, useFactory: () => new AppConfig() }],
  exports: [AppConfig],
})
class ConfigModule {}

@Module({
  imports: [
    ConfigModule,
    DbModule,
    AuthModule,
    WebsitesModule,
    IngestModule,
    SessionsModule,
    FlowsModule,
    RunsModule,
    ResultsModule,
    AiModule,
    NotificationsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Registered globally so a new endpoint is protected by default and
    // forgetting a decorator produces a 401 rather than an open route.
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
