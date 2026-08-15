/**
 * Database configuration, read once from the environment.
 *
 * The schema name is the interesting part. Total Retest is designed to live
 * inside someone else's Postgres, so it owns exactly one schema and never
 * qualifies a table name in SQL — connections set `search_path` instead. That
 * keeps the configured name out of every query file and guarantees nothing
 * lands in `public` by accident.
 */

/** Schema names we are willing to put into a connection string. */
const SAFE_SCHEMA_NAME = /^[A-Za-z0-9_-]{1,63}$/;

export interface DbConfig {
  connectionString: string;
  schema: string;
  ssl: boolean;
  /** Pool ceiling. Runners want fewer, the API wants more. */
  maxConnections: number;
}

export function loadDbConfig(env: NodeJS.ProcessEnv = process.env): DbConfig {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  }

  const schema = env.DB_SCHEMA?.trim() || 'total-retest';
  if (!SAFE_SCHEMA_NAME.test(schema)) {
    throw new Error(
      `DB_SCHEMA "${schema}" is not a usable schema name. ` +
        'Use letters, digits, underscores and hyphens only (max 63 characters).',
    );
  }

  return {
    connectionString,
    schema,
    ssl: (env.DATABASE_SSL ?? '').toLowerCase() === 'require',
    maxConnections: Number(env.DB_POOL_MAX ?? 10),
  };
}

/**
 * Quote an identifier for use in SQL.
 *
 * Only ever applied to the schema name, which is already validated above — but
 * the hyphen in the default `total-retest` genuinely needs quoting, so this is
 * not theoretical.
 */
export function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}
