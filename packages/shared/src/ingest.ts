import { z } from 'zod';
import { NetworkRecord } from './network.js';
import { InitialState, RecordingEnvironment } from './session.js';
import { SessionStep } from './steps.js';

/**
 * The recorder → API wire protocol.
 *
 * Everything here arrives from a browser on a third-party website, so it is
 * fully untrusted: every field is bounded, every array is capped, and the API
 * parses with these schemas before a single value reaches the database.
 */

/** Header carrying the website's public project key. */
export const PROJECT_KEY_HEADER = 'x-tr-project-key';
/** Header the runner sets during replay so backends can branch on it. */
export const IS_TEST_HEADER = 'x-total-retest-is-test';

/** Caps, enforced by the schemas below and mirrored in the recorder's batching. */
export const MAX_STEPS_PER_BATCH = 500;
export const MAX_NETWORK_PER_BATCH = 200;
export const MAX_RRWEB_EVENTS_PER_CHUNK = 2000;

/**
 * Ceiling on a single ingest request body, applied by the API's body parser.
 *
 * The counts above cannot bound a request on their own: one network body is
 * allowed 256KB, and one rrweb full snapshot with its fonts inlined as data:
 * URIs runs to megabytes, so a chunk of 2000 events is routinely far larger
 * than any count suggests. The recorder measures what it queues and keeps each
 * request comfortably under this; the limit is the backstop for a caller that
 * does not.
 */
export const MAX_INGEST_BODY_BYTES = 8 * 1024 * 1024;

/**
 * Handshake the recorder performs before capturing anything.
 *
 * This is the recorder-side half of the whitelist: if the caller's origin is
 * not in `allowedOrigins`, the recorder disables itself and buffers nothing.
 * The API enforces the same rule independently — a patched recorder gains
 * nothing.
 */
export const IngestConfigResponse = z.object({
  websiteId: z.string().uuid(),
  /** Whether *this* request's Origin is allowed. Recorder fails closed on false. */
  originAllowed: z.boolean(),
  /** 0..1. Recorder rolls once per session and drops the session if it loses. */
  sampleRate: z.number().min(0).max(1).default(1),
  /** CSS selectors whose subtree text and input values are masked. */
  maskSelectors: z.array(z.string().max(512)).max(200).default([]),
  /** Extra JSON keys to redact in network bodies, on top of the defaults. */
  redactBodyKeys: z.array(z.string().max(128)).max(200).default([]),
  /** URL prefixes never recorded — used to exclude our own ingest calls. */
  ignoreUrlPrefixes: z.array(z.string().max(2048)).max(100).default([]),
});
export type IngestConfigResponse = z.infer<typeof IngestConfigResponse>;

export const StartSessionRequest = z.object({
  environment: RecordingEnvironment,
  initialState: InitialState,
  /** Client-side session id, so retries after a network blip are idempotent. */
  clientSessionId: z.string().uuid(),
  /** Optional human label from window.TotalRetest.start({ label }). */
  label: z.string().max(255).optional(),
});
export type StartSessionRequest = z.infer<typeof StartSessionRequest>;

export const StartSessionResponse = z.object({
  sessionId: z.string().uuid(),
  /** Echoed back so the recorder can stop early if sampling excluded it. */
  recording: z.boolean(),
});
export type StartSessionResponse = z.infer<typeof StartSessionResponse>;

/**
 * A batch of semantic steps and network records.
 *
 * Steps and network arrive together because they interleave in time and the
 * dashboard timeline needs both. rrweb goes to its own endpoint so a heavy
 * DOM stream can never delay or starve the stream that drives replay.
 */
export const IngestEventsRequest = z.object({
  sessionId: z.string().uuid(),
  steps: z.array(SessionStep).max(MAX_STEPS_PER_BATCH).default([]),
  network: z.array(NetworkRecord).max(MAX_NETWORK_PER_BATCH).default([]),
});
export type IngestEventsRequest = z.infer<typeof IngestEventsRequest>;

/**
 * A chunk of the rrweb DOM stream, for human playback only.
 *
 * Events are passed through opaquely: rrweb owns this format, and validating
 * its internals here would only couple us to their version. We bound the count
 * and the request size instead.
 */
export const IngestRrwebRequest = z.object({
  sessionId: z.string().uuid(),
  chunkIndex: z.number().int().nonnegative(),
  events: z.array(z.unknown()).max(MAX_RRWEB_EVENTS_PER_CHUNK),
});
export type IngestRrwebRequest = z.infer<typeof IngestRrwebRequest>;

export const EndSessionRequest = z.object({
  sessionId: z.string().uuid(),
  /** Why recording stopped, for triage. */
  reason: z.enum(['pagehide', 'explicit', 'timeout', 'error']).default('explicit'),
  /** Custom values from window.TotalRetest.recordCustomValues. */
  customValues: z.record(z.unknown()).optional(),
});
export type EndSessionRequest = z.infer<typeof EndSessionRequest>;

export const IngestAck = z.object({
  ok: z.literal(true),
  /** How many rows the server actually stored, after de-duplicating by seq. */
  stored: z.number().int().nonnegative(),
});
export type IngestAck = z.infer<typeof IngestAck>;
