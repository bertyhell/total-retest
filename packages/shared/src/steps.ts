import { z } from 'zod';
import { TargetDescriptor } from './target.js';

/**
 * The semantic step stream — what the runner actually replays.
 *
 * Deliberately small and high-level. We do NOT record every keystroke (the
 * debounced `input` step carries the final value) or every mousemove: a
 * replay only needs the actions that change application state, and a smaller
 * stream makes flow signatures stable enough to deduplicate.
 */
export const StepType = z.enum([
  'navigate',
  'click',
  'dblclick',
  'contextmenu',
  'input',
  'select',
  'check',
  'key',
  'submit',
  'scroll',
  'resize',
  'custom',
]);
export type StepType = z.infer<typeof StepType>;

/** Steps after which the runner takes a screenshot. */
export const SCREENSHOT_AFTER: readonly StepType[] = [
  'navigate',
  'click',
  'dblclick',
  'select',
  'check',
  'submit',
  'key',
] as const;

/** Keys worth recording individually. Ordinary typing arrives as an `input` step. */
export const RECORDED_KEYS: readonly string[] = [
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
] as const;

export const StepMeta = z
  .object({
    /** Pointer coordinates relative to the element, for the coordinate fallback. */
    offsetX: z.number().optional(),
    offsetY: z.number().optional(),
    /** Modifier keys held during a click or keypress. */
    modifiers: z.array(z.enum(['Alt', 'Control', 'Meta', 'Shift'])).optional(),
    /** navigate: how the URL changed. */
    navigationKind: z.enum(['load', 'pushState', 'replaceState', 'popstate', 'hashchange']).optional(),
    /** scroll: absolute scroll position after the event. */
    scrollX: z.number().optional(),
    scrollY: z.number().optional(),
    /** resize: viewport after the event. */
    width: z.number().optional(),
    height: z.number().optional(),
    /** input: true when the value was masked and the replay must not reuse it. */
    masked: z.boolean().optional(),
    /** custom: caller-supplied payload from window.TotalRetest.recordCustomEvent. */
    custom: z.unknown().optional(),
  })
  .passthrough();
export type StepMeta = z.infer<typeof StepMeta>;

/** One replayable action. `seq` is dense and monotonic within a session. */
export const SessionStep = z.object({
  seq: z.number().int().nonnegative(),
  /** Milliseconds since the session started. Drives the replay's virtual clock. */
  tsOffsetMs: z.number().int().nonnegative(),
  type: StepType,
  /** Absent for viewport-level steps (navigate, resize, page scroll). */
  target: TargetDescriptor.optional(),
  /**
   * Type-dependent payload:
   *   navigate → the URL          input  → the text typed
   *   select   → the option value check  → "true" | "false"
   *   key      → the key name     custom → the event name
   */
  value: z.string().max(64 * 1024).optional(),
  meta: StepMeta.default({}),
});
export type SessionStep = z.infer<typeof SessionStep>;
