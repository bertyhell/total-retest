/**
 * Flow signature embeddings.
 *
 * Hand-written because TypeSQL's Postgres analyser mishandles parameters bound
 * to a *nullable array* column: for `signature_embedding real[]` it either
 * emits `[...params.embedding]` against a `number[] | null` type, or drops the
 * parameter from the generated signature altogether while still referencing it.
 *
 * Keeping the column nullable is the right call regardless — NULL genuinely
 * means "never embedded", which is a different thing from an empty vector, and
 * reshaping the schema to dodge a codegen bug would trade a real distinction
 * for a cosmetic one.
 */
import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

/**
 * Attach (or clear) a flow's signature embedding.
 *
 * Separate from flow insertion on purpose: embedding needs a model round trip,
 * and may be skipped entirely when no AI endpoint is configured. A flow must be
 * usable before — and without — any of that.
 */
export async function setFlowEmbedding(
  client: Queryable,
  params: { id: string; embedding: readonly number[] | null },
): Promise<void> {
  await client.query(
    `UPDATE flows SET signature_embedding = $2::real[], updated_at = now() WHERE id = $1`,
    [params.id, params.embedding === null ? null : Array.from(params.embedding)],
  );
}

export interface FlowEmbedding {
  id: string;
  name: string;
  signature: string;
  embedding: number[];
}

/**
 * Every embedded flow for a website, for similarity search.
 *
 * Loaded into memory and compared in the application rather than in the
 * database. At the scale a single website reaches — hundreds of flows, rarely
 * thousands — cosine over a few hundred 768-float vectors costs well under a
 * millisecond, which is far less than the round trip it would take to push the
 * work into Postgres. Doing it here also means no pgvector dependency, and
 * `CREATE EXTENSION` typically needs superuser, which someone pointing this at
 * their own managed database usually does not have.
 */
export async function listFlowEmbeddings(
  client: Queryable,
  params: { websiteId: string },
): Promise<FlowEmbedding[]> {
  const { rows } = await client.query<{
    id: string;
    name: string;
    signature: string;
    signature_embedding: number[] | null;
  }>(
    `SELECT id, name, signature, signature_embedding
     FROM flows
     WHERE website_id = $1 AND status <> 'deprecated' AND signature_embedding IS NOT NULL`,
    [params.websiteId],
  );

  return rows
    .filter((row): row is typeof row & { signature_embedding: number[] } =>
      Array.isArray(row.signature_embedding) && row.signature_embedding.length > 0,
    )
    .map((row) => ({
      id: row.id,
      name: row.name,
      signature: row.signature,
      embedding: row.signature_embedding,
    }));
}

/**
 * Cosine similarity of two equal-length vectors, in [-1, 1].
 *
 * Returns 0 for mismatched or zero-magnitude inputs rather than NaN, so a
 * stale embedding written by a different model can never poison a comparison
 * into looking like a perfect match.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;

  let dot = 0;
  let magnitudeA = 0;
  let magnitudeB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] as number;
    const y = b[i] as number;
    dot += x * y;
    magnitudeA += x * x;
    magnitudeB += y * y;
  }

  const denominator = Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB);
  return denominator === 0 ? 0 : dot / denominator;
}
