import { z } from 'zod';

/**
 * A request/response pair captured at record time and replayed as a stub.
 *
 * Stubbing every backend call from the recording is what makes replays
 * side-effect free: no test accounts, no fixture data, and no false failures
 * from a list that gained a row since the session was recorded.
 */

/** Bodies above this are truncated. Keeps a heavy session from blowing up ingest. */
export const MAX_BODY_BYTES = 256 * 1024;

/** Header names whose values are replaced with `[redacted]` before leaving the browser. */
export const REDACTED_HEADERS: readonly string[] = [
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
] as const;

/** JSON keys redacted anywhere in a request or response body. */
export const REDACTED_BODY_KEYS: readonly string[] = [
  'password',
  'passwd',
  'secret',
  'token',
  'access_token',
  'refresh_token',
  'apiKey',
  'api_key',
  'authorization',
  'creditCard',
  'cardNumber',
  'cvv',
  'ssn',
] as const;

/**
 * Query parameters stripped when normalising a URL for stub matching.
 * Cache-busters change on every page load, so an exact-URL match would miss.
 */
export const DEFAULT_VOLATILE_QUERY_PARAMS: readonly string[] = [
  '_',
  't',
  'ts',
  'cb',
  'nonce',
  'cachebust',
  'v',
  '_t',
] as const;

export const HttpMethod = z.enum([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);
export type HttpMethod = z.infer<typeof HttpMethod>;

/** What the runner does when a replayed page makes a call we have no recording for. */
export const NetworkMissPolicy = z.enum([
  /** Let it hit the real network. Fast to get going, but not side-effect free. */
  'passthrough',
  /** Fail the request. Surfaces gaps loudly. */
  'abort',
  /** Answer 200 with an empty body. Keeps the page moving. */
  'empty-200',
]);
export type NetworkMissPolicy = z.infer<typeof NetworkMissPolicy>;

export const NetworkBody = z.object({
  /** Base64 for binary, UTF-8 text otherwise. */
  data: z.string(),
  encoding: z.enum(['utf8', 'base64']),
  /** True when the original exceeded MAX_BODY_BYTES and `data` is a prefix. */
  truncated: z.boolean().default(false),
  /** Original byte length before any truncation. */
  byteLength: z.number().int().nonnegative(),
});
export type NetworkBody = z.infer<typeof NetworkBody>;

export const NetworkRecord = z.object({
  seq: z.number().int().nonnegative(),
  tsOffsetMs: z.number().int().nonnegative(),
  method: HttpMethod,
  url: z.string().max(4096),
  status: z.number().int().min(0).max(999),
  statusText: z.string().max(255).optional(),
  requestHeaders: z.record(z.string()).default({}),
  responseHeaders: z.record(z.string()).default({}),
  requestBody: NetworkBody.optional(),
  responseBody: NetworkBody.optional(),
  durationMs: z.number().nonnegative().optional(),
  /** fetch | xmlhttprequest — kept for display, not used for matching. */
  initiatorType: z.string().max(64).optional(),
  /** True when the request failed at the transport layer (CORS, DNS, offline). */
  failed: z.boolean().default(false),
});
export type NetworkRecord = z.infer<typeof NetworkRecord>;

/**
 * Strip volatile query params and the fragment so two runs of the same page
 * produce the same key. Sorts remaining params so parameter order can't cause
 * a miss. Falls back to the raw string if the URL is unparseable.
 */
export function normalizeUrl(
  rawUrl: string,
  volatileParams: readonly string[] = DEFAULT_VOLATILE_QUERY_PARAMS,
): string {
  try {
    const url = new URL(rawUrl);
    url.hash = '';
    for (const param of volatileParams) url.searchParams.delete(param);
    url.searchParams.sort();
    return url.toString();
  } catch {
    return rawUrl;
  }
}

/** Match key for the exact-match pass: method plus the full URL. */
export function exactMatchKey(method: string, url: string): string {
  return `${method.toUpperCase()} ${url}`;
}

/** Match key for the normalised pass: method plus the cache-buster-free URL. */
export function normalizedMatchKey(
  method: string,
  url: string,
  volatileParams?: readonly string[],
): string {
  return `${method.toUpperCase()} ${normalizeUrl(url, volatileParams)}`;
}

/** Match key for the loose pass: method plus origin and path, no query. */
export function pathMatchKey(method: string, url: string): string {
  try {
    const parsed = new URL(url);
    return `${method.toUpperCase()} ${parsed.origin}${parsed.pathname}`;
  } catch {
    return `${method.toUpperCase()} ${url}`;
  }
}

/**
 * Match key for the loosest pass: method plus pathname, with no origin at all.
 *
 * This is what makes same-origin APIs replayable. An application recorded on
 * `http://localhost:5173` calling `/api/login` is replayed against, say,
 * `https://staging.example.com`, where that same call now goes to a different
 * origin — so every origin-qualified key misses, and the request would fall
 * through to the real backend. Since most applications call their own backend
 * on their own origin, that would be nearly every request.
 *
 * Deliberately the last rung of the cascade: two different hosts can share a
 * path (`api.a.com/v1/users` and `api.b.com/v1/users`), so this is only
 * consulted once the origin-qualified keys have all missed.
 */
export function pathOnlyMatchKey(method: string, url: string): string {
  try {
    return `${method.toUpperCase()} ${new URL(url).pathname}`;
  } catch {
    return `${method.toUpperCase()} ${url}`;
  }
}
