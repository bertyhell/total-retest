/**
 * @total-retest/shared
 *
 * The type source for everything that is not a database column.
 *
 * TypeSQL generates types for query *results*, but a jsonb column comes back
 * as `unknown` and nothing types the wire format at all. These zod schemas
 * cover exactly that gap: untrusted recorder payloads are parsed at the API
 * boundary, and jsonb values are parsed on the way back out — in the API and
 * again in the runner.
 *
 * Division of labour: TypeSQL owns column types, this package owns wire and
 * jsonb types. No overlap.
 */

export * from './ai.js';
export * from './auth.js';
export * from './flow.js';
export * from './ingest.js';
export * from './network.js';
export * from './notification.js';
export * from './run.js';
export * from './session.js';
export * from './steps.js';
export * from './target.js';
export * from './website.js';
