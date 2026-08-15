import { Global, Module, OnApplicationShutdown, Inject } from '@nestjs/common';
import { createPool, loadDbConfig, type Pool } from '@total-retest/db';

export const PG_POOL = Symbol('PG_POOL');

/**
 * Provides the single Postgres pool.
 *
 * Global because nearly every module needs it and threading an import through
 * each one adds no safety. The pool's connections set `search_path` to the
 * configured schema at startup, so no query in this codebase names a schema.
 */
@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: (): Pool => createPool(loadDbConfig()),
    },
  ],
  exports: [PG_POOL],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Drain connections on shutdown so a rolling deploy doesn't leave them open. */
  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
