import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, type Pool } from '../pool.js';
import { claimNextRun } from './queue.js';
import { cosineSimilarity, listFlowEmbeddings, setFlowEmbedding } from './embeddings.js';
import { insertNetworkRecords, insertSteps, nextOrdinals, refreshSessionCounts } from './batch-ingest.js';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const SCHEMA = process.env.TEST_DB_SCHEMA ?? 'total-retest';
const describeIfDb = TEST_DATABASE_URL ? describe : describe.skip;

describe('cosineSimilarity', () => {
  it('is 1 for identical vectors and 0 for orthogonal ones', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1);
  });

  it('ignores magnitude, so vector scale cannot fake similarity', () => {
    expect(cosineSimilarity([1, 2, 3], [10, 20, 30])).toBeCloseTo(1);
  });

  it('returns 0 rather than NaN for degenerate input', () => {
    // A stale embedding from a different model has the wrong width. Returning
    // NaN here would compare as false against every threshold, but returning
    // 1 would silently mark an unrelated flow a duplicate.
    expect(cosineSimilarity([1, 2, 3], [1, 2])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });
});

describeIfDb('manual queries (integration)', () => {
  let pool: Pool;
  let websiteId: string;
  let sessionId: string;

  beforeAll(async () => {
    pool = createPool({
      connectionString: TEST_DATABASE_URL!,
      schema: SCHEMA,
      ssl: false,
      maxConnections: 4,
    });

    const website = await pool.query<{ id: string }>(
      `INSERT INTO websites (name, base_url, project_key) VALUES ($1, $2, $3) RETURNING id`,
      ['manual test', 'https://manual.test', `manual-${Date.now()}`],
    );
    websiteId = website.rows[0]!.id;

    const session = await pool.query<{ id: string }>(
      `INSERT INTO sessions (website_id, client_session_id, environment)
       VALUES ($1, gen_random_uuid(), '{"url":"https://manual.test"}'::jsonb) RETURNING id`,
      [websiteId],
    );
    sessionId = session.rows[0]!.id;
  });

  afterAll(async () => {
    if (websiteId) await pool.query(`DELETE FROM websites WHERE id = $1`, [websiteId]);
    await pool?.end();
  });

  it('inserts a batch of steps in one round trip', async () => {
    const inserted = await insertSteps(pool, sessionId, [
      { seq: 0, tsOffsetMs: 0, type: 'navigate', target: null, value: '/login', meta: '{}' },
      {
        seq: 1,
        tsOffsetMs: 120,
        type: 'click',
        target: JSON.stringify({ tagName: 'button', nthPath: 'b', text: 'Go' }),
        value: null,
        meta: '{"offsetX":4}',
      },
    ]);
    expect(inserted).toBe(2);
  });

  it('makes a retried batch idempotent instead of duplicating it', async () => {
    // The recorder resends after a network blip without asking what we already
    // have, so a replay of the same seq range must be a no-op.
    const again = await insertSteps(pool, sessionId, [
      { seq: 0, tsOffsetMs: 0, type: 'navigate', target: null, value: '/login', meta: '{}' },
      { seq: 1, tsOffsetMs: 120, type: 'click', target: null, value: null, meta: '{}' },
    ]);
    expect(again).toBe(0);

    const { rows } = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM session_steps WHERE session_id = $1`,
      [sessionId],
    );
    expect(rows[0]!.count).toBe(2);
  });

  it('handles an empty batch without a query', async () => {
    expect(await insertSteps(pool, sessionId, [])).toBe(0);
    expect(await insertNetworkRecords(pool, sessionId, [])).toBe(0);
  });

  it('round-trips network bodies as bytes', async () => {
    const body = Buffer.from(JSON.stringify({ hello: 'world' }), 'utf8');
    const inserted = await insertNetworkRecords(pool, sessionId, [
      {
        seq: 0,
        tsOffsetMs: 50,
        method: 'GET',
        url: 'https://api.manual.test/me?_=123',
        normalizedUrl: 'https://api.manual.test/me',
        pathKey: 'GET https://api.manual.test/me',
        ordinal: 0,
        status: 200,
        statusText: 'OK',
        requestHeaders: '{}',
        responseHeaders: '{"content-type":"application/json"}',
        requestBody: null,
        requestBodyTruncated: false,
        requestBodyBytes: null,
        responseBody: body,
        responseBodyTruncated: false,
        responseBodyBytes: body.byteLength,
        durationMs: 12.5,
        initiatorType: 'fetch',
        failed: false,
      },
    ]);
    expect(inserted).toBe(1);

    const { rows } = await pool.query<{ response_body: Buffer }>(
      `SELECT response_body FROM network_records WHERE session_id = $1 AND seq = 0`,
      [sessionId],
    );
    expect(rows[0]!.response_body.toString('utf8')).toBe('{"hello":"world"}');
  });

  it('reports how many times each request has already been recorded', async () => {
    // Ordinals let a polled endpoint replay its changing responses in order,
    // and they have to continue across incrementally-arriving batches.
    const ordinals = await nextOrdinals(pool, sessionId);
    expect(ordinals.get('GET https://api.manual.test/me')).toBe(1);
    expect(ordinals.get('GET https://api.manual.test/absent')).toBeUndefined();
  });

  it('recounts session totals rather than trusting increments', async () => {
    await refreshSessionCounts(pool, sessionId);
    const { rows } = await pool.query<{ step_count: number; network_count: number }>(
      `SELECT step_count, network_count FROM sessions WHERE id = $1`,
      [sessionId],
    );
    expect(rows[0]!.step_count).toBe(2);
    expect(rows[0]!.network_count).toBe(1);
  });

  it('returns undefined from an empty queue instead of throwing', async () => {
    // This is the whole reason the claim query is hand-written: the generated
    // version reads field 0 of `undefined` on every idle poll.
    await pool.query(`DELETE FROM test_runs WHERE website_id = $1`, [websiteId]);
    await expect(claimNextRun(pool, { runnerId: 'test-runner' })).resolves.toBeUndefined();
  });

  it('hands one queued run to exactly one runner', async () => {
    await pool.query(
      `INSERT INTO test_runs (website_id, trigger, target_url) VALUES ($1, 'manual', $2)`,
      [websiteId, 'https://manual.test'],
    );

    const [first, second] = await Promise.all([
      claimNextRun(pool, { runnerId: 'runner-a' }),
      claimNextRun(pool, { runnerId: 'runner-b' }),
    ]);

    const claims = [first, second].filter(Boolean);
    expect(claims).toHaveLength(1);
    expect(claims[0]!.targetUrl).toBe('https://manual.test');
  });

  it('stores and reads back a flow embedding', async () => {
    const flow = await pool.query<{ id: string }>(
      `INSERT INTO flows (website_id, session_id, name, signature, signature_hash)
       VALUES ($1, $2, 'embedded flow', 'nav /a', $3) RETURNING id`,
      [websiteId, sessionId, `hash-${Date.now()}`],
    );
    const flowId = flow.rows[0]!.id;

    expect(await listFlowEmbeddings(pool, { websiteId })).toHaveLength(0);

    await setFlowEmbedding(pool, { id: flowId, embedding: [0.1, 0.2, 0.3] });
    const embedded = await listFlowEmbeddings(pool, { websiteId });
    expect(embedded).toHaveLength(1);
    expect(embedded[0]!.embedding.map((n) => Number(n.toFixed(3)))).toEqual([0.1, 0.2, 0.3]);

    await setFlowEmbedding(pool, { id: flowId, embedding: null });
    expect(await listFlowEmbeddings(pool, { websiteId })).toHaveLength(0);
  });
});
