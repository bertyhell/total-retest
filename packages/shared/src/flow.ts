import { z } from 'zod';

/**
 * A flow is a session promoted to a test: the steps that get replayed on every
 * run, and the thing baselines and approvals hang off.
 */

export const FlowStatus = z.enum([
  /** Replayed on every run. */
  'active',
  /** Proposed by AI triage, waiting for a human to accept or reject it. */
  'suggested',
  /** Temporarily skipped, but still believed to be valid. */
  'disabled',
  /**
   * The feature this flow exercised no longer exists, so the flow can never
   * pass again and its failures are noise. Excluded from every future run,
   * kept visible with its history, baselines frozen rather than deleted.
   *
   * Distinct from `disabled`: disabling says "not now", deprecating says
   * "never again, and that is correct".
   */
  'deprecated',
]);
export type FlowStatus = z.infer<typeof FlowStatus>;

/** Statuses whose flows are picked up by a run. */
export const RUNNABLE_FLOW_STATUSES: readonly FlowStatus[] = ['active'] as const;

export const Flow = z.object({
  id: z.string().uuid(),
  websiteId: z.string().uuid(),
  sessionId: z.string().uuid(),
  name: z.string().max(255),
  description: z.string().max(4000).nullable(),
  /** True while name/description are still exactly what the model wrote. */
  aiGenerated: z.boolean().default(false),
  status: FlowStatus,
  tags: z.array(z.string().max(64)).max(50).default([]),
  /** Optional trim of the source session, inclusive start, exclusive end. */
  stepStart: z.number().int().nonnegative().nullable(),
  stepEnd: z.number().int().nonnegative().nullable(),
  /** Screenshot masks on top of the website-level ones. */
  maskSelectors: z.array(z.string().max(512)).max(200).default([]),
  /** Canonical rendering of the steps — see buildFlowSignature. */
  signature: z.string(),
  signatureHash: z.string().max(64),
  deprecatedAt: z.string().nullable(),
  deprecatedBy: z.string().uuid().nullable(),
  deprecationReason: z.string().max(2000).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Flow = z.infer<typeof Flow>;

export const DeprecateFlowRequest = z.object({
  /** Why it no longer makes sense — shown in the flow list next to the badge. */
  reason: z.string().max(2000).optional(),
});
export type DeprecateFlowRequest = z.infer<typeof DeprecateFlowRequest>;

export const PromoteSessionRequest = z.object({
  sessionId: z.string().uuid(),
  name: z.string().max(255).optional(),
  description: z.string().max(4000).optional(),
  stepStart: z.number().int().nonnegative().optional(),
  stepEnd: z.number().int().nonnegative().optional(),
  tags: z.array(z.string().max(64)).max(50).optional(),
});
export type PromoteSessionRequest = z.infer<typeof PromoteSessionRequest>;
