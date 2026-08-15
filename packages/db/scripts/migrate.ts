/**
 * Migration runner.
 *
 * Runs as a one-shot container before the API and runner start, and locally
 * via `npm run db:migrate`. Safe to run concurrently: `advisoryLockMode: wait`
 * means a second container blocks on the lock rather than racing or failing.
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runner } from 'node-pg-migrate';
import { loadDbConfig } from '../src/config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../migrations');

async function main(): Promise<void> {
  const direction = process.argv[2] === 'down' ? 'down' : 'up';
  const config = loadDbConfig();

  console.log(
    `[migrate] ${direction} — schema "${config.schema}", migrations in ${migrationsDir}`,
  );

  const applied = await runner({
    databaseUrl: config.ssl
      ? { connectionString: config.connectionString, ssl: { rejectUnauthorized: false } }
      : config.connectionString,
    dir: migrationsDir,
    direction,
    // One migration at a time when rolling back, so a mistake is recoverable.
    count: direction === 'down' ? 1 : undefined,
    migrationsTable: 'pgmigrations',
    // Everything Total Retest owns lives in one schema, including the record of
    // which migrations have run — so uninstalling is a single DROP SCHEMA and
    // the user's `public` is never touched.
    schema: config.schema,
    migrationsSchema: config.schema,
    createSchema: true,
    createMigrationsSchema: true,
    // All-or-nothing: a half-applied schema is worse than none.
    singleTransaction: true,
    // Two API/runner containers may boot together; the second should wait for
    // the first rather than crash-looping.
    advisoryLockMode: 'wait',
  });

  if (applied.length === 0) {
    console.log('[migrate] already up to date');
  } else {
    for (const migration of applied) console.log(`[migrate] applied ${migration.name}`);
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error('[migrate] failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
