/**
 * @total-retest/db
 *
 * Owns every SQL statement in the system.
 *
 * Most queries live in `src/queries/*.sql` and are compiled to typed functions
 * by TypeSQL, which infers parameter and result types by describing each
 * statement against a live Postgres. The handful TypeSQL cannot express are
 * hand-written in `src/manual/` with the same call signature, so callers can't
 * tell which is which.
 *
 * Note that jsonb columns arrive typed as `any` — TypeSQL has no way to know
 * what is inside them. Parse those with the zod schemas from
 * `@total-retest/shared` at the boundary; that division is deliberate.
 */

export { loadDbConfig, quoteIdent, type DbConfig } from './config.js';
export { maybeOne, exactlyOne } from './maybe-one.js';
export {
  createPool,
  withTransaction,
  verifyConnection,
  type Pool,
  type PoolClient,
} from './pool.js';

// Hand-written escape hatches. Each carries a comment explaining what TypeSQL
// could not express; they share the generated functions' call signature so a
// query can move in or out of here without touching call sites.
export { claimNextRun, type ClaimedRun } from './manual/queue.js';
export {
  setFlowEmbedding,
  listFlowEmbeddings,
  cosineSimilarity,
  type FlowEmbedding,
} from './manual/embeddings.js';
export {
  insertSteps,
  insertNetworkRecords,
  refreshSessionCounts,
  nextOrdinals,
  type StepRow,
  type NetworkRow,
} from './manual/batch-ingest.js';

// Generated query functions.
export * from './queries/index.js';
