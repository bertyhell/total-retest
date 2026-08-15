import pg from 'pg';
import { loadDbConfig, quoteIdent, type DbConfig } from './config.js';

const { Pool, types } = pg;

/**
 * Postgres returns bigint (int8) as a string to avoid precision loss. Every
 * int8 we produce is a COUNT, which will never approach 2^53, so parsing it to
 * a number here saves every call site from doing it.
 */
types.setTypeParser(types.builtins.INT8, (value: string) => Number.parseInt(value, 10));

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

/**
 * Build a pool whose every connection starts with the right `search_path`.
 *
 * This is set via the libpq `options` startup parameter rather than a `SET`
 * in a `connect` event handler, because node-postgres does not await event
 * handlers: a query could otherwise reach the server before the SET landed and
 * resolve against `public`. Passing it at startup makes that race impossible.
 *
 * `pg_catalog` is appended explicitly. Postgres would prepend it implicitly
 * anyway, but naming it means our schema still takes precedence for anything
 * that shadows a builtin, while builtins remain reachable.
 */
export function createPool(config: DbConfig = loadDbConfig()): Pool {
  return new Pool({
    connectionString: config.connectionString,
    max: config.maxConnections,
    ssl: config.ssl ? { rejectUnauthorized: false } : undefined,
    options: `-c search_path=${quoteIdent(config.schema)},pg_catalog`,
    // A replay run can sit idle between flows; keep connections warm but not
    // forever, so a restarted database does not leave dead handles behind.
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

/**
 * Run `fn` inside a transaction, rolling back on any throw.
 *
 * Used wherever a write spans more than one table — approving a baseline, for
 * instance, must supersede the old row and insert the new one atomically or
 * the "exactly one current baseline" index will be violated.
 */
export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {
      // The rollback failing means the connection is already broken; the
      // original error is the one worth surfacing.
    });
    throw error;
  } finally {
    client.release();
  }
}

/** Confirm the database is reachable and pointed at the expected schema. */
export async function verifyConnection(pool: Pool, expectedSchema: string): Promise<void> {
  const { rows } = await pool.query<{ current_schema: string | null }>(
    'SELECT current_schema() AS current_schema',
  );
  const actual = rows[0]?.current_schema ?? null;
  if (actual !== expectedSchema) {
    throw new Error(
      `Expected search_path to resolve to schema "${expectedSchema}" but got ` +
        `${actual === null ? 'nothing (the schema does not exist)' : `"${actual}"`}. ` +
        'Run migrations first: npm run db:migrate',
    );
  }
}
