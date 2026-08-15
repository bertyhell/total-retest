/**
 * Batch inserts for the ingest hot path.
 *
 * Hand-written because TypeSQL generates one function call per row, and a
 * recorder batch carries up to 500 steps and 200 network records. Sending
 * those as 700 statements would make ingest latency scale with session
 * activity — exactly backwards. `unnest` turns each batch into a single
 * round trip regardless of size.
 *
 * `ON CONFLICT DO NOTHING` against the (session_id, seq) primary key is what
 * makes a retried batch idempotent: the recorder can resend after a network
 * blip without creating duplicates or needing to ask what we already have.
 */
import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export interface StepRow {
  seq: number;
  tsOffsetMs: number;
  type: string;
  /** Serialised TargetDescriptor, or null for viewport-level steps. */
  target: string | null;
  value: string | null;
  /** Serialised StepMeta. */
  meta: string;
}

export interface NetworkRow {
  seq: number;
  tsOffsetMs: number;
  method: string;
  url: string;
  normalizedUrl: string;
  pathKey: string;
  ordinal: number;
  status: number;
  statusText: string | null;
  requestHeaders: string;
  responseHeaders: string;
  requestBody: Buffer | null;
  requestBodyTruncated: boolean;
  requestBodyBytes: number | null;
  responseBody: Buffer | null;
  responseBodyTruncated: boolean;
  responseBodyBytes: number | null;
  durationMs: number | null;
  initiatorType: string | null;
  failed: boolean;
}

/** Insert a batch of steps. Returns how many were new. */
export async function insertSteps(
  client: Queryable,
  sessionId: string,
  steps: readonly StepRow[],
): Promise<number> {
  if (steps.length === 0) return 0;

  const { rowCount } = await client.query(
    `INSERT INTO session_steps (session_id, seq, ts_offset_ms, type, target, value, meta)
     SELECT $1::uuid, s.seq, s.ts_offset_ms, s.type, s.target, s.value, s.meta
     FROM unnest($2::int[], $3::int[], $4::text[], $5::jsonb[], $6::text[], $7::jsonb[])
       AS s(seq, ts_offset_ms, type, target, value, meta)
     ON CONFLICT (session_id, seq) DO NOTHING`,
    [
      sessionId,
      steps.map((s) => s.seq),
      steps.map((s) => s.tsOffsetMs),
      steps.map((s) => s.type),
      steps.map((s) => s.target),
      steps.map((s) => s.value),
      steps.map((s) => s.meta),
    ],
  );
  return rowCount ?? 0;
}

/** Insert a batch of network records. Returns how many were new. */
export async function insertNetworkRecords(
  client: Queryable,
  sessionId: string,
  records: readonly NetworkRow[],
): Promise<number> {
  if (records.length === 0) return 0;

  const { rowCount } = await client.query(
    `INSERT INTO network_records (
       session_id, seq, ts_offset_ms, method, url, normalized_url, path_key, ordinal,
       status, status_text, request_headers, response_headers,
       request_body, request_body_truncated, request_body_bytes,
       response_body, response_body_truncated, response_body_bytes,
       duration_ms, initiator_type, failed)
     SELECT $1::uuid, n.seq, n.ts_offset_ms, n.method, n.url, n.normalized_url, n.path_key,
            n.ordinal, n.status, n.status_text, n.request_headers, n.response_headers,
            n.request_body, n.request_body_truncated, n.request_body_bytes,
            n.response_body, n.response_body_truncated, n.response_body_bytes,
            n.duration_ms, n.initiator_type, n.failed
     FROM unnest(
       $2::int[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[], $8::int[],
       $9::int[], $10::text[], $11::jsonb[], $12::jsonb[],
       $13::bytea[], $14::boolean[], $15::int[],
       $16::bytea[], $17::boolean[], $18::int[],
       $19::float8[], $20::text[], $21::boolean[]
     ) AS n(seq, ts_offset_ms, method, url, normalized_url, path_key, ordinal,
            status, status_text, request_headers, response_headers,
            request_body, request_body_truncated, request_body_bytes,
            response_body, response_body_truncated, response_body_bytes,
            duration_ms, initiator_type, failed)
     ON CONFLICT (session_id, seq) DO NOTHING`,
    [
      sessionId,
      records.map((r) => r.seq),
      records.map((r) => r.tsOffsetMs),
      records.map((r) => r.method),
      records.map((r) => r.url),
      records.map((r) => r.normalizedUrl),
      records.map((r) => r.pathKey),
      records.map((r) => r.ordinal),
      records.map((r) => r.status),
      records.map((r) => r.statusText),
      records.map((r) => r.requestHeaders),
      records.map((r) => r.responseHeaders),
      records.map((r) => r.requestBody),
      records.map((r) => r.requestBodyTruncated),
      records.map((r) => r.requestBodyBytes),
      records.map((r) => r.responseBody),
      records.map((r) => r.responseBodyTruncated),
      records.map((r) => r.responseBodyBytes),
      records.map((r) => r.durationMs),
      records.map((r) => r.initiatorType),
      records.map((r) => r.failed),
    ],
  );
  return rowCount ?? 0;
}

/**
 * Recompute a session's denormalised counters from the rows themselves.
 *
 * Deliberately a recount rather than an increment: batches can be retried and
 * partially deduplicated, so adding "how many I just sent" would drift. This
 * runs once per batch and is cheap on the primary-key indexes.
 */
export async function refreshSessionCounts(client: Queryable, sessionId: string): Promise<void> {
  await client.query(
    `UPDATE sessions SET
       step_count        = (SELECT count(*) FROM session_steps WHERE session_id = $1),
       network_count     = (SELECT count(*) FROM network_records WHERE session_id = $1),
       rrweb_event_count = (SELECT coalesce(sum(event_count), 0) FROM rrweb_chunks WHERE session_id = $1)
     WHERE id = $1`,
    [sessionId],
  );
}

/**
 * Next free ordinal for each (method, normalized_url) already stored.
 *
 * The runner replays repeated identical requests in recorded order, so a
 * polled endpoint returns its changing responses rather than the first one
 * forever. Because batches arrive incrementally, the ordinal for a new record
 * has to continue from what is already persisted.
 */
export async function nextOrdinals(
  client: Queryable,
  sessionId: string,
): Promise<Map<string, number>> {
  const { rows } = await client.query<{ method: string; normalized_url: string; used: number }>(
    `SELECT method, normalized_url, count(*)::int AS used
     FROM network_records WHERE session_id = $1
     GROUP BY method, normalized_url`,
    [sessionId],
  );
  return new Map(rows.map((r) => [`${r.method} ${r.normalized_url}`, r.used]));
}
