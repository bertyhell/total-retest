/**
 * Hand-written queries that TypeSQL's inference can't express correctly.
 *
 * Kept deliberately small and in the same shape as the generated functions —
 * `(client, params) => Promise<...>` — so call sites can't tell the difference
 * and moving a query in or out of here is a local change.
 */
import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export interface ClaimedRun {
  id: string;
  websiteId: string;
  targetUrl: string;
  commitSha: string | null;
}

/**
 * Claim one queued run for this runner.
 *
 * Hand-written for one reason: TypeSQL sees the `LIMIT 1` in the subselect and
 * types the result as a single non-nullable row, but an empty queue makes the
 * UPDATE match nothing. The generated mapper would then read field 0 of
 * `undefined` and throw on every idle poll — which, on a queue that is idle
 * most of the time, is every poll.
 *
 * `FOR UPDATE SKIP LOCKED` is what lets several runner containers share one
 * queue without a broker: each skips rows another has locked instead of
 * blocking behind them.
 */
export async function claimNextRun(
  client: Queryable,
  params: { runnerId: string },
): Promise<ClaimedRun | undefined> {
  const { rows } = await client.query<{
    id: string;
    website_id: string;
    target_url: string;
    commit_sha: string | null;
  }>(
    `UPDATE test_runs
     SET status = 'running', locked_by = $1, locked_at = now(), started_at = now()
     WHERE id = (
       SELECT id FROM test_runs
       WHERE status = 'queued'
       ORDER BY queued_at
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     RETURNING id, website_id, target_url, commit_sha`,
    [params.runnerId],
  );

  const row = rows[0];
  return row
    ? {
        id: row.id,
        websiteId: row.website_id,
        targetUrl: row.target_url,
        commitSha: row.commit_sha,
      }
    : undefined;
}
