import { z } from 'zod';
import { NetworkMissPolicy } from './network.js';

/**
 * Per-website tuning, stored as jsonb so adding a knob needs no migration.
 * Every field has a default, so an existing row stays valid as this grows.
 */
export const WebsiteSettings = z.object({
  /** Viewport used for replay. Overrides whatever the session was recorded at. */
  viewportWidth: z.number().int().positive().default(1280),
  viewportHeight: z.number().int().positive().default(800),

  /**
   * Fraction of pixels allowed to differ before a step fails.
   * 0.001 (0.1%) tolerates font antialiasing without hiding a moved button.
   */
  diffThreshold: z.number().min(0).max(1).default(0.001),

  /**
   * Per-pixel colour tolerance handed to pixelmatch (0 = exact, 1 = anything).
   * Raise if your CI renders slightly differently from your dev machine.
   */
  pixelThreshold: z.number().min(0).max(1).default(0.1),

  /**
   * Selectors painted over before every screenshot. Use for clocks, avatars,
   * random ids — anything that legitimately changes between runs. Masking at
   * capture time beats ignoring regions afterwards, because the masked area
   * can never contribute a diff at all.
   */
  maskSelectors: z.array(z.string().max(512)).max(200).default([]),

  /** Extra pause after the page settles, for animations we can't detect. */
  settleDelayMs: z.number().int().min(0).max(10_000).default(0),

  /** What to do when a replayed page makes a call we have no recording for. */
  onNetworkMiss: NetworkMissPolicy.default('empty-200'),

  /** Query params stripped when matching stubs, on top of the built-in list. */
  volatileQueryParams: z.array(z.string().max(128)).max(100).default([]),

  /** Regexes matched against `METHOD url` as a last-resort stub match. */
  networkPatterns: z
    .array(z.object({ pattern: z.string().max(1024), method: z.string().max(16).optional() }))
    .max(100)
    .default([]),

  /** Masking and redaction pushed down to the recorder via the config handshake. */
  recorderMaskSelectors: z.array(z.string().max(512)).max(200).default([]),
  recorderRedactBodyKeys: z.array(z.string().max(128)).max(200).default([]),
  sampleRate: z.number().min(0).max(1).default(1),

  /**
   * When true, AI-detected novel flows are promoted straight to `active`.
   * Off by default: the AI decides what gets tested, so the safe posture is a
   * review queue where a human clicks accept.
   */
  aiAutoPromote: z.boolean().default(false),
});
export type WebsiteSettings = z.infer<typeof WebsiteSettings>;

export const DEFAULT_WEBSITE_SETTINGS: WebsiteSettings = WebsiteSettings.parse({});

/**
 * An origin permitted to record against a website.
 *
 * Only whitelisted origins can store user flows. Stored normalised so
 * `HTTPS://Example.com:443/` and `https://example.com` cannot both exist and
 * disagree.
 */
export const AllowedOrigin = z.object({
  id: z.string().uuid(),
  websiteId: z.string().uuid(),
  /** Normalised scheme://host[:port], no trailing slash, lowercased. */
  origin: z.string().max(512),
  /** When true, `https://*.example.com` matches any single-label subdomain. */
  wildcard: z.boolean().default(false),
  enabled: z.boolean().default(true),
  createdAt: z.string(),
});
export type AllowedOrigin = z.infer<typeof AllowedOrigin>;

/**
 * Normalise an origin for storage and comparison.
 *
 * Accepts a bare host (`example.com` → `https://example.com`) so the UI is
 * forgiving, and drops default ports so `:443` and the implicit form match.
 * Returns null when the input can't be read as an origin at all.
 */
export function normalizeOrigin(input: string): string | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;

  // A wildcard host is not a legal URL, so swap in a placeholder to parse it
  // and put the star back afterwards.
  const isWildcard = withScheme.includes('://*.');
  const parseable = isWildcard ? withScheme.replace('://*.', '://wildcard-placeholder.') : withScheme;

  let url: URL;
  try {
    url = new URL(parseable);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const isDefaultPort =
    (url.protocol === 'https:' && url.port === '443') ||
    (url.protocol === 'http:' && url.port === '80');
  const port = url.port && !isDefaultPort ? `:${url.port}` : '';
  const host = isWildcard ? url.hostname.replace('wildcard-placeholder.', '*.') : url.hostname;

  return `${url.protocol}//${host}${port}`;
}

/**
 * Does `origin` (already normalised) match this whitelist entry?
 *
 * Wildcards match exactly one extra label, so `https://*.example.com` covers
 * `app.example.com` but not `a.b.example.com` — a deliberately tight reading,
 * since a loose one would let any attacker-controlled sub-subdomain record.
 */
export function originMatches(
  origin: string,
  entry: { origin: string; wildcard: boolean; enabled: boolean },
): boolean {
  if (!entry.enabled) return false;
  if (!entry.wildcard) return origin === entry.origin;

  const starIndex = entry.origin.indexOf('://*.');
  if (starIndex === -1) return origin === entry.origin;

  const scheme = entry.origin.slice(0, starIndex + 3);
  const suffix = entry.origin.slice(starIndex + 4); // ".example.com" (+ optional port)
  if (!origin.startsWith(scheme)) return false;

  const rest = origin.slice(scheme.length);
  if (!rest.endsWith(suffix)) return false;

  const label = rest.slice(0, rest.length - suffix.length);
  return label.length > 0 && !label.includes('.');
}
