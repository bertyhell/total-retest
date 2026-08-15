import { hostname } from 'node:os';
import { createPool, loadDbConfig, verifyConnection } from '@total-retest/db';
import { RunWorker } from './worker.js';

/**
 * Runner entry point.
 *
 * Long-lived process that claims queued runs and replays them. Scale by
 * running more replicas: the Postgres queue hands each run to exactly one.
 */
async function main(): Promise<void> {
  const config = loadDbConfig();
  const pool = createPool(config);
  await verifyConnection(pool, config.schema);

  const worker = new RunWorker({
    pool,
    screenshotDir: process.env.SCREENSHOT_DIR ?? '/data/screenshots',
    concurrency: Number(process.env.RUNNER_CONCURRENCY ?? 4),
    pollIntervalMs: Number(process.env.RUNNER_POLL_INTERVAL_MS ?? 2000),
    flowTimeoutMs: Number(process.env.RUNNER_FLOW_TIMEOUT_MS ?? 180_000),
    // Identifies which container holds a run's lock, so a stuck run can be
    // traced to a specific replica.
    runnerId: `${hostname()}-${process.pid}`,
    log: (message) => console.log(`[runner] ${message}`),
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[runner] ${signal} received, finishing current work`);
    await worker.stop();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await worker.start();
}

main().catch((error: unknown) => {
  console.error('[runner] fatal:', error instanceof Error ? error.message : error);
  process.exit(1);
});
