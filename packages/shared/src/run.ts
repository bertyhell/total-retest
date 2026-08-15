import { z } from 'zod';

export const RunTrigger = z.enum(['manual', 'api', 'schedule', 'webhook']);
export type RunTrigger = z.infer<typeof RunTrigger>;

export const RunStatus = z.enum(['queued', 'running', 'completed', 'failed', 'cancelled']);
export type RunStatus = z.infer<typeof RunStatus>;

export const ResultStatus = z.enum([
  /** Every step matched its baseline. */
  'passed',
  /** At least one step differed beyond the threshold. */
  'failed',
  /** The replay itself broke — element never appeared, page crashed, timeout. */
  'error',
  /** Was failed, then a human confirmed the new rendering is correct. */
  'approved',
  /** No baseline existed, so this run's screenshots became one. */
  'new_baseline',
]);
export type ResultStatus = z.infer<typeof ResultStatus>;

/** Statuses that should alert. `approved` deliberately does not. */
export const ALERTING_RESULT_STATUSES: readonly ResultStatus[] = ['failed', 'error'] as const;

export const ScreenshotKind = z.enum(['actual', 'diff']);
export type ScreenshotKind = z.infer<typeof ScreenshotKind>;

/**
 * A call the replayed page made that we had no recording for.
 *
 * Worth surfacing prominently: a miss usually means the app gained a new API
 * call, which is exactly the kind of change a visual diff might not catch.
 */
export const NetworkMiss = z.object({
  method: z.string().max(16),
  url: z.string().max(4096),
  count: z.number().int().positive(),
  handledAs: z.enum(['passthrough', 'abort', 'empty-200']),
});
export type NetworkMiss = z.infer<typeof NetworkMiss>;

/** Per-step outcome, written by the runner and read by the diff viewer. */
export const StepOutcome = z.object({
  stepIndex: z.number().int().nonnegative(),
  seq: z.number().int().nonnegative(),
  type: z.string().max(32),
  /** Which locator strategy actually found the element. Null for viewport steps. */
  resolvedBy: z.string().max(32).nullable(),
  /** True when only nthPath or coordinates worked — the UI flags these. */
  brittle: z.boolean().default(false),
  durationMs: z.number().nonnegative(),
  error: z.string().max(4000).nullable(),
  diffRatio: z.number().min(0).max(1).nullable(),
  /** Set when this step's diff exceeded the threshold. */
  failed: z.boolean().default(false),
});
export type StepOutcome = z.infer<typeof StepOutcome>;

export const CreateRunRequest = z.object({
  websiteId: z.string().uuid(),
  /** Where to replay against. Defaults to the website's base URL. */
  targetUrl: z.string().max(2048).optional(),
  /** Recorded on the run so a failure can be traced to a deploy. */
  commitSha: z.string().max(64).optional(),
  /** Restrict to specific flows. Omit to run every active flow. */
  flowIds: z.array(z.string().uuid()).max(1000).optional(),
});
export type CreateRunRequest = z.infer<typeof CreateRunRequest>;

/**
 * Approving says "this new rendering is correct" and makes the run's actual
 * screenshots the baseline going forward. Omit `stepIndex` to approve the
 * whole result.
 */
export const ApproveRequest = z.object({
  note: z.string().max(2000).optional(),
});
export type ApproveRequest = z.infer<typeof ApproveRequest>;

/** Rejecting records that a failure is a genuine bug. Status stays `failed`. */
export const RejectRequest = z.object({
  note: z.string().max(2000).optional(),
});
export type RejectRequest = z.infer<typeof RejectRequest>;
