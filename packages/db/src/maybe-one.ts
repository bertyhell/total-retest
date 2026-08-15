import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

/**
 * Adapt a generated single-row query so it reports "no rows" instead of crashing.
 *
 * ## Why this exists
 *
 * TypeSQL types every data-modifying statement with a RETURNING clause as
 * yielding one non-nullable row, and generates:
 *
 *     .then(res => mapArrayToFooResult(res.rows[0]))
 *
 * That assumption does not hold. `UPDATE ... WHERE id = $1 RETURNING ...`
 * matches zero rows for an id that does not exist, as does `DELETE`, as does
 * `INSERT ... ON CONFLICT DO NOTHING`. The mapper then indexes into
 * `undefined` and the promise rejects with a `TypeError` that says nothing
 * about what actually happened — on what is simply the not-found path.
 *
 * This affects roughly half the generated queries, so patching each call site
 * was not an option, and neither was matching on the TypeError's message:
 * that would silently swallow genuine mapper bugs.
 *
 * ## How it works
 *
 * The generated functions only ever use `.query()` on the client they are
 * given, so we hand them a proxy. When the real query comes back empty, the
 * proxy substitutes a single empty row: the mapper then builds an object whose
 * every field is `undefined` rather than throwing, and we discard it and
 * return `undefined`. Emptiness is decided by the actual row count, never by
 * inspecting an error, so a real failure still propagates untouched.
 *
 * ## Usage
 *
 *     const row = await maybeOne(this.pool, (client) => websiteUpdate(client, data, params));
 *     if (!row) throw new NotFoundException(...);
 *
 * Only for queries TypeSQL typed as returning a single row. Ones that already
 * return an array are correct as generated — an empty array is a truthful
 * "nothing matched" — and should be destructured normally.
 */
export async function maybeOne<T>(
  client: Queryable,
  run: (client: Queryable) => Promise<T>,
): Promise<T | undefined> {
  let matchedNothing = false;

  const proxy = {
    query: async (config: unknown, values?: unknown[]) => {
      const result = await (client.query as (c: unknown, v?: unknown[]) => Promise<{ rows: unknown[] }>)(
        config,
        values,
      );
      if (result.rows.length === 0) {
        matchedNothing = true;
        // Generated mappers read positionally off `rows[0]`; an empty row makes
        // every field undefined instead of throwing. The object is discarded.
        result.rows = [[]];
      }
      return result;
    },
  } as unknown as Queryable;

  const mapped = await run(proxy);
  return matchedNothing ? undefined : mapped;
}

/**
 * Same as `maybeOne`, but throws a descriptive error when nothing matched.
 *
 * For writes whose target is already known to exist — where an empty result
 * means an invariant broke rather than a bad request, and failing loudly beats
 * returning undefined into code that will not check it.
 */
export async function exactlyOne<T>(
  client: Queryable,
  run: (client: Queryable) => Promise<T>,
  description: string,
): Promise<T> {
  const row = await maybeOne(client, run);
  if (row === undefined) {
    throw new Error(`Expected ${description} to affect exactly one row, but it matched none`);
  }
  return row;
}
