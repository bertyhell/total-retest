import { z } from 'zod';

/**
 * Browser state captured the moment recording started, restored before replay
 * so the app boots into the same logged-in, feature-flagged world it was
 * recorded in.
 */
export const InitialState = z.object({
  localStorage: z.record(z.string()).default({}),
  sessionStorage: z.record(z.string()).default({}),
  /** Non-httpOnly cookies only — the recorder cannot see the rest. */
  cookies: z
    .array(
      z.object({
        name: z.string(),
        value: z.string(),
        domain: z.string().optional(),
        path: z.string().optional(),
      }),
    )
    .default([]),
});
export type InitialState = z.infer<typeof InitialState>;

/** Everything about the browser that affects rendering, so replay can match it. */
export const RecordingEnvironment = z.object({
  url: z.string().max(4096),
  userAgent: z.string().max(1024),
  viewportWidth: z.number().int().positive(),
  viewportHeight: z.number().int().positive(),
  devicePixelRatio: z.number().positive().default(1),
  locale: z.string().max(32).default('en-US'),
  timezone: z.string().max(64).default('UTC'),
});
export type RecordingEnvironment = z.infer<typeof RecordingEnvironment>;

export const SessionStatus = z.enum([
  /** Recorder is still sending. */
  'recording',
  /** Cleanly ended, ready for triage. */
  'complete',
  /** Recorder went away without an end call; salvageable but suspect. */
  'abandoned',
  /** Too short, errored, or rejected by triage. Never becomes a flow. */
  'discarded',
]);
export type SessionStatus = z.infer<typeof SessionStatus>;

/**
 * A session shorter than this is almost always a page load with a stray click.
 * Below the threshold we mark it discarded rather than offering it for triage.
 */
export const MIN_STEPS_FOR_FLOW = 3;
