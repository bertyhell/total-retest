import { z } from 'zod';

/**
 * How a step's target element was located when the runner replayed it.
 *
 * Stored per step on the result so the dashboard can flag brittle selectors:
 * a flow that only ever resolves via `nthPath` or `coordinates` will break the
 * moment anyone touches the markup, and is worth adding a test id for.
 *
 * Ordered from most to least durable — this is also the order the runner tries.
 */
export const TargetStrategy = z.enum([
  'testId',
  'id',
  'roleAndName',
  'placeholderOrName',
  'cssPath',
  'text',
  'nthPath',
  'coordinates',
]);
export type TargetStrategy = z.infer<typeof TargetStrategy>;

/** The strategies the runner attempts, in order. */
export const TARGET_STRATEGY_ORDER: readonly TargetStrategy[] = [
  'testId',
  'id',
  'roleAndName',
  'placeholderOrName',
  'cssPath',
  'text',
  'nthPath',
  'coordinates',
] as const;

export const BoundingBox = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
export type BoundingBox = z.infer<typeof BoundingBox>;

/**
 * Everything the recorder knows about the element a step acted on.
 *
 * This is the single most important structure in the system. rrweb records
 * DOM nodes by internal numeric id, which is meaningless when replaying
 * against a freshly built app — so we capture a redundant set of human-stable
 * handles instead and let the runner try them in order of durability.
 *
 * Every field is optional except `tagName` and `nthPath`, because a bare
 * `<div>` with no attributes and no text still has a position in the tree.
 */
export const TargetDescriptor = z.object({
  /** `data-testid` / `data-test` / `data-cy`, whichever is present. */
  testId: z.string().max(255).optional(),
  /** Element `id`, ignored when it looks generated (see isStableId). */
  id: z.string().max(255).optional(),
  /** Explicit `role` attribute, or the implicit ARIA role for the tag. */
  role: z.string().max(64).optional(),
  /** Accessible name: aria-label, aria-labelledby text, or visible label. */
  accessibleName: z.string().max(255).optional(),
  tagName: z.string().max(64),
  /** Trimmed visible text, capped — used as a last-resort locator. */
  text: z.string().max(255).optional(),
  placeholder: z.string().max(255).optional(),
  /** `name` attribute, meaningful on form controls. */
  name: z.string().max(255).optional(),
  ariaLabel: z.string().max(255).optional(),
  /** Optimal unique selector from @medv/finder. May go stale on refactors. */
  cssPath: z.string().max(2048).optional(),
  /** Full nth-child chain from the document root. Always present, always brittle. */
  nthPath: z.string().max(4096),
  /** Set when the element lives inside an iframe, so the runner can enter it. */
  frameUrl: z.string().max(2048).optional(),
  /** Viewport-relative box at record time. Powers the coordinate fallback. */
  boundingBox: BoundingBox.optional(),
  /** Page scroll at record time, so a coordinate click can be re-anchored. */
  scrollX: z.number().default(0),
  scrollY: z.number().default(0),
});
export type TargetDescriptor = z.infer<typeof TargetDescriptor>;
