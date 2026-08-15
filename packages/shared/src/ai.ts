import { z } from 'zod';
import type { SessionStep } from './steps.js';

/**
 * AI flow triage: deciding whether a newly recorded session is a genuinely new
 * user journey or a repeat of one already covered, and giving each promoted
 * flow a human-readable name and description.
 *
 * The expensive part is deliberately last. Most sessions are resolved by an
 * exact signature hash (free) or a vector similarity search (~100ms), and only
 * the genuinely ambiguous middle band reaches the language model.
 */

// ── Flow signatures ────────────────────────────────────────────────────────

/** Steps that describe *where you went and what you did*, not how you scrolled. */
const SIGNIFICANT_STEP_TYPES = new Set([
  'navigate',
  'click',
  'dblclick',
  'contextmenu',
  'input',
  'select',
  'check',
  'key',
  'submit',
  'custom',
]);

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT = /^\d+$/;
const LONG_HEX_SEGMENT = /^[0-9a-f]{16,}$/i;

/**
 * Collapse a URL to a route shape: no origin, no query, and identifier-looking
 * path segments replaced with `:id`.
 *
 * Without this, visiting `/websites/abc-123` and `/websites/def-456` would look
 * like two different journeys when they are the same one with different data.
 */
export function normalizePathForSignature(rawUrl: string): string {
  let pathname: string;
  try {
    pathname = new URL(rawUrl, 'http://placeholder.invalid').pathname;
  } catch {
    pathname = rawUrl.split('?')[0] ?? rawUrl;
  }

  const segments = pathname.split('/').filter(Boolean);
  const normalized = segments.map((segment) =>
    UUID_SEGMENT.test(segment) || NUMERIC_SEGMENT.test(segment) || LONG_HEX_SEGMENT.test(segment)
      ? ':id'
      : segment.toLowerCase(),
  );
  return `/${normalized.join('/')}`;
}

/**
 * The most human-meaningful handle for an element, preferring what a person
 * would call it over what the markup calls it.
 */
function labelForStep(step: SessionStep): string {
  const target = step.target;
  if (!target) return '';
  const candidate =
    target.accessibleName ??
    target.ariaLabel ??
    target.text ??
    target.placeholder ??
    target.name ??
    target.testId ??
    target.id ??
    target.tagName;
  return candidate.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40);
}

/**
 * Render steps as a canonical, value-free string.
 *
 * Concrete values are dropped on purpose: two people logging in with different
 * accounts performed the *same* journey, and a signature that included their
 * email addresses would never match. What survives is the shape of the
 * journey — which is what "is this flow already covered?" actually asks.
 *
 * Stable across recordings of the same journey, which is what makes the free
 * hash-equality check catch the majority of duplicates before any model runs.
 */
export function buildFlowSignature(steps: readonly SessionStep[]): string {
  const parts: string[] = [];

  for (const step of steps) {
    if (!SIGNIFICANT_STEP_TYPES.has(step.type)) continue;

    switch (step.type) {
      case 'navigate':
        parts.push(`nav ${normalizePathForSignature(step.value ?? '')}`);
        break;
      case 'input':
        parts.push(`type[${labelForStep(step)}]`);
        break;
      case 'select':
        parts.push(`select[${labelForStep(step)}]`);
        break;
      case 'check':
        parts.push(`check[${labelForStep(step)}]`);
        break;
      case 'key':
        parts.push(`key[${step.value ?? ''}]`);
        break;
      case 'custom':
        parts.push(`custom[${step.value ?? ''}]`);
        break;
      default:
        parts.push(`${step.type}[${labelForStep(step)}]`);
    }
  }

  // Collapse runs of the same action — typing into one field can produce
  // several input steps, and repeat clicks on a paginator shouldn't make an
  // otherwise identical journey look novel.
  const deduped = parts.filter((part, index) => part !== parts[index - 1]);
  return deduped.join(' → ');
}

// ── Triage verdicts ────────────────────────────────────────────────────────

export const TriageOutcome = z.enum([
  /** Signature hash already present. Free, certain. */
  'duplicate_exact',
  /** Cosine similarity above AI_SIM_HIGH. */
  'duplicate_similar',
  /** The model judged it a repeat of an existing flow. */
  'duplicate_llm',
  /** Below AI_SIM_LOW, or the model said it is new. Becomes a flow. */
  'novel',
  /** Too few steps to be a meaningful journey. */
  'too_short',
  /** No AI configured, or the provider errored. Left for manual promotion. */
  'skipped',
]);
export type TriageOutcome = z.infer<typeof TriageOutcome>;

/**
 * What the language model must return when adjudicating the ambiguous band.
 *
 * Constrained to this shape on purpose. Flow signatures contain page text the
 * recorded site controls, so a hostile string could try to talk the model into
 * something — but the only thing it can influence is these three fields, and
 * none of them is an instruction we execute.
 */
export const DuplicateVerdict = z.object({
  duplicate: z.boolean(),
  /** Which existing flow it duplicates. Only meaningful when duplicate is true. */
  ofFlowId: z.string().uuid().nullable().default(null),
  reason: z.string().max(500),
});
export type DuplicateVerdict = z.infer<typeof DuplicateVerdict>;

/** What the model writes for a newly promoted flow. */
export const FlowNaming = z.object({
  /** Imperative and short, e.g. "Create a website and whitelist an origin". */
  name: z.string().min(1).max(120),
  description: z.string().min(1).max(600),
});
export type FlowNaming = z.infer<typeof FlowNaming>;

/**
 * An audit record for every triage decision.
 *
 * The AI decides what gets tested, so every verdict is inspectable after the
 * fact: which model, which prompt version, what the scores were, how long it
 * took, and what it actually said.
 */
export const AiDecision = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  outcome: TriageOutcome,
  /** Best cosine similarity found, null when no existing flow to compare to. */
  topSimilarity: z.number().min(-1).max(1).nullable(),
  /** The flows compared against, most similar first. */
  candidates: z
    .array(z.object({ flowId: z.string().uuid(), similarity: z.number() }))
    .max(10)
    .default([]),
  model: z.string().max(128).nullable(),
  promptVersion: z.string().max(32).nullable(),
  latencyMs: z.number().int().nonnegative().nullable(),
  /** Raw model output, kept verbatim for debugging bad verdicts. */
  rawResponse: z.string().max(8000).nullable(),
  error: z.string().max(2000).nullable(),
  createdAt: z.string(),
});
export type AiDecision = z.infer<typeof AiDecision>;

/** Bump when a prompt changes, so old decisions stay attributable. */
export const PROMPT_VERSION = 'v1';
