import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, type Pool } from './pool.js';
import { exactlyOne, maybeOne } from './maybe-one.js';
import { websiteUpdate, websiteDelete, websiteInsert, originDelete } from './queries/index.js';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const SCHEMA = process.env.TEST_DB_SCHEMA ?? 'total-retest';
const describeIfDb = TEST_DATABASE_URL ? describe : describe.skip;

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

describeIfDb('maybeOne (integration)', () => {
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

  it('returns undefined when an UPDATE matches nothing', async () => {
    // Without the adapter this rejects with "Cannot read properties of
    // undefined (reading '0')" from inside the generated mapper.
    const row = await maybeOne(pool, (client) =>
      websiteUpdate(
        client,
        { name: 'ghost', baseUrl: 'https://ghost.test', settings: {} },
        { id: MISSING_ID },
      ),
    );
    expect(row).toBeUndefined();
  });

  it('returns undefined when a DELETE matches nothing', async () => {
    expect(await maybeOne(pool, (c) => websiteDelete(c, { id: MISSING_ID }))).toBeUndefined();
    expect(await maybeOne(pool, (c) => originDelete(c, { id: MISSING_ID }))).toBeUndefined();
  });

  it('returns the real row when one matched', async () => {
    const key = `maybe-one-${Date.now()}`;
    const inserted = await maybeOne(pool, (c) =>
      websiteInsert(c, {
        name: 'maybeOne test',
        baseUrl: 'https://maybe.test',
        projectKey: key,
        settings: {},
      }),
    );
    expect(inserted?.project_key).toBe(key);

    const updated = await maybeOne(pool, (c) =>
      websiteUpdate(
        c,
        { name: 'renamed', baseUrl: 'https://maybe.test', settings: { diffThreshold: 0.5 } },
        { id: inserted!.id },
      ),
    );
    expect(updated?.name).toBe('renamed');
    expect(updated?.settings).toEqual({ diffThreshold: 0.5 });

    expect(await maybeOne(pool, (c) => websiteDelete(c, { id: inserted!.id }))).toBeDefined();
  });

  it('still propagates genuine database errors rather than reporting no rows', async () => {
    // The adapter decides emptiness from the row count, never from an error, so
    // a real failure must not be mistaken for "nothing matched".
    await expect(
      maybeOne(pool, (c) => websiteInsert(c, {
        name: 'bad',
        baseUrl: 'https://bad.test',
        projectKey: null as unknown as string, // project_key is NOT NULL
        settings: {},
      })),
    ).rejects.toThrow();
  });

  it('exactlyOne names what was missing', async () => {
    await expect(
      exactlyOne(pool, (c) => websiteDelete(c, { id: MISSING_ID }), 'website delete'),
    ).rejects.toThrow(/website delete.*matched none/);
  });
});
