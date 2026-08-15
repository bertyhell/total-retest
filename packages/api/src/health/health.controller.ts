import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Pool } from '@total-retest/db';
import { PG_POOL } from '../db/db.module';
import { Public } from '../auth/auth.guard';
import { AppConfig } from '../config/app-config';

@Controller()
export class HealthController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly config: AppConfig,
  ) {}

  /**
   * Liveness plus a real database round trip.
   *
   * Compose gates the API's dependents on this, so it has to fail when the
   * database is unreachable — a process that is up but cannot query is not
   * healthy for our purposes.
   */
  @Public()
  @Get('health')
  async health() {
    try {
      await this.pool.query('SELECT 1');
    } catch (error) {
      throw new ServiceUnavailableException({
        status: 'unhealthy',
        database: error instanceof Error ? error.message : 'unreachable',
      });
    }

    return {
      status: 'ok',
      database: 'ok',
      notifications: this.config.notificationsEnabled ? 'enabled' : 'disabled',
      ai: this.config.aiEnabled ? 'enabled' : 'disabled',
    };
  }
}
