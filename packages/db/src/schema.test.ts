/**
 * Integration tests against a real Postgres.
 *
 * Skipped automatically when TEST_DATABASE_URL is unset, so `npm test` still
 * works without a database. To run them:
 *
 *   docker run -d --name tr-postgres-dev -e POSTGRES_USER=totalretest \
 *     -e POSTGRES_PASSWORD=totalretest -e POSTGRES_DB=totalretest \
 *     -p 5433:5432 postgres:17-alpine
 *   TEST_DATABASE_URL=postgres://totalretest:totalretest@localhost:5433/totalretest \
 *     npm run db:migrate && npm test -w @total-retest/db
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDbConfig, quoteIdent } from './config.js';
import { createPool, verifyConnection, withTransaction, type Pool } from './pool.js';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const SCHEMA = process.env.TEST_DB_SCHEMA ?? 'total-retest';

const describeIfDb = TEST_DATABASE_URL ? describe : describe.skip;

describe('loadDbConfig', () => {
  it('defaults to the total-retest schema', () => {
    const config = loadDbConfig({ DATABASE_URL: 'postgres://x/y' });
    expect(config.schema).toBe('total-retest');
  });

  it('refuses a schema name that would need escaping beyond quoting', () => {
    expect(() => loadDbConfig({ DATABASE_URL: 'postgres://x/y', DB_SCHEMA: 'a"b' })).toThrow(
      /not a usable schema name/,
    );
    expect(() => loadDbConfig({ DATABASE_URL: 'postgres://x/y', DB_SCHEMA: 'a b' })).toThrow();
    expect(() => loadDbConfig({ DATABASE_URL: 'postgres://x/y', DB_SCHEMA: 'x'.repeat(64) })).toThrow();
  });

  it('explains itself when DATABASE_URL is missing', () => {
    expect(() => loadDbConfig({})).toThrow(/DATABASE_URL is not set/);
  });
});

describe('quoteIdent', () => {
  it('quotes the hyphen in the default schema name', () => {
    expect(quoteIdent('total-retest')).toBe('"total-retest"');
  });

  it('doubles embedded quotes', () => {
    expect(quoteIdent('we"ird')).toBe('"we""ird"');
  });
});

describeIfDb('schema (integration)', () => {
  let pool: Pool;

  beforeAll(() => {
    pool = createPool({
      connectionString: TEST_DATABASE_URL!,
      schema: SCHEMA,
      ssl: false,
      maxConnections: 4,
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('resolves unqualified names into the configured schema', async () => {
    // The whole bring-your-own-database story rests on this: no query in the
    // codebase names the schema, so if search_path were not set at connection
    // startup every table would resolve against public instead.
    await expect(verifyConnection(pool, SCHEMA)).resolves.toBeUndefined();
  });

  it('creates nothing in public', async () => {
    const { rows } = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    expect(rows[0]?.count).toBe(0);
  });

  it('allows only one current baseline per (flow, step)', async () => {
    // The partial unique index is what makes approval history safe: superseded
    // rows accumulate, but exactly one row per step is ever "current".
    const { rows } = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = $1 AND indexname = 'baselines_current_key'`,
      [SCHEMA],
    );
    expect(rows[0]?.indexdef).toMatch(/UNIQUE/);
    expect(rows[0]?.indexdef).toMatch(/superseded_at IS NULL/);
  });

  it('allows only one live flow per signature, but frees it on deprecation', async () => {
    const { rows } = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = $1 AND indexname = 'flows_website_signature_key'`,
      [SCHEMA],
    );
    expect(rows[0]?.indexdef).toMatch(/UNIQUE/);
    expect(rows[0]?.indexdef).toMatch(/deprecated/);
  });

  it('refuses to delete a screenshot an approved baseline still points at', async () => {
    // Retention pruning deletes old runs. This foreign key is what stops it
    // taking a live baseline image with it.
    const { rows } = await pool.query<{ confdeltype: string }>(
      `SELECT c.confdeltype
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       WHERE n.nspname = $1 AND t.relname = 'baselines' AND c.contype = 'f'
         AND c.confrelid = (SELECT oid FROM pg_class WHERE relname = 'screenshots'
                            AND relnamespace = n.oid)`,
      [SCHEMA],
    );
    expect(rows[0]?.confdeltype).toBe('r'); // 'r' = RESTRICT
  });

  it('rolls back a failed transaction', async () => {
    const key = `tx-test-${Date.now()}`;
    await expect(
      withTransaction(pool, async (client) => {
        await client.query(
          `INSERT INTO websites (name, base_url, project_key) VALUES ($1, $2, $3)`,
          ['tx test', 'https://tx.test', key],
        );
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const { rows } = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM websites WHERE project_key = $1`,
      [key],
    );
    expect(rows[0]?.count).toBe(0);
  });
});
