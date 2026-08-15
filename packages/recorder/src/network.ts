import type { NetworkRequest } from '@rrweb/types';

/**
 * Turning rrweb's network capture into stub-ready records.
 *
 * We use rrweb's official network plugin rather than patching `fetch` and
 * `XMLHttpRequest` ourselves. It already handles both, plus the
 * `PerformanceObserver` backfill that recovers requests which happened before
 * the recorder initialised — which is the hard part, and the reason the
 * snippet has to load synchronously.
 *
 * The plugin emits into the rrweb event stream. We split those events back out
 * at emit time so network records reach their own table: replay reads them to
 * stub responses and must never have to load the DOM stream to do it.
 */

const MAX_BODY_BYTES = 256 * 1024;

const REDACTED_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
]);

const DEFAULT_REDACTED_BODY_KEYS = [
  'password',
  'passwd',
  'secret',
  'token',
  'access_token',
  'refresh_token',
  'apikey',
  'api_key',
  'authorization',
  'creditcard',
  'cardnumber',
  'cvv',
  'ssn',
];

export interface NetworkRecord {
  seq: number;
  tsOffsetMs: number;
  method: string;
  url: string;
  status: number;
  statusText?: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody?: { data: string; encoding: 'utf8'; truncated: boolean; byteLength: number };
  responseBody?: { data: string; encoding: 'utf8'; truncated: boolean; byteLength: number };
  durationMs?: number;
  initiatorType?: string;
  failed: boolean;
}

export interface NetworkOptions {
  /** URL prefixes never recorded — our own ingest endpoints, above all. */
  ignoreUrlPrefixes: string[];
  /** Extra JSON keys to redact, on top of the defaults. */
  redactBodyKeys: string[];
}

/**
 * Build the plugin's `transformRequestFn`.
 *
 * This is the plugin's documented footgun: without excluding our own uploads,
 * the recorder records its own POSTs, which enlarges the next POST, which
 * records that — an unbounded feedback loop. Returning `undefined` drops a
 * request entirely.
 */
export function buildTransformRequestFn(options: NetworkOptions) {
  const redactKeys = new Set(
    [...DEFAULT_REDACTED_BODY_KEYS, ...options.redactBodyKeys].map((key) => key.toLowerCase()),
  );

  return (request: NetworkRequest): NetworkRequest | undefined => {
    const url = String(request.name ?? '');
    if (options.ignoreUrlPrefixes.some((prefix) => url.startsWith(prefix))) return undefined;

    return {
      ...request,
      requestHeaders: redactHeaders(request.requestHeaders),
      responseHeaders: redactHeaders(request.responseHeaders),
      requestBody: redactBody(request.requestBody, redactKeys),
      responseBody: redactBody(request.responseBody, redactKeys),
    };
  };
}

function redactHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!headers) return headers;
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    result[name] = REDACTED_HEADERS.has(name.toLowerCase()) ? '[redacted]' : value;
  }
  return result;
}

/**
 * Redact sensitive keys anywhere in a JSON body, at any depth.
 *
 * Non-JSON bodies are passed through untouched — we cannot see inside them to
 * redact selectively, and dropping them wholesale would break replay for every
 * form-encoded or protobuf API.
 */
function redactBody(body: string | null | undefined, redactKeys: Set<string>): string | null | undefined {
  if (body === null || body === undefined || body === '') return body;

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }

  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      const result: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        result[key] = redactKeys.has(key.toLowerCase()) ? '[redacted]' : walk(child);
      }
      return result;
    }
    return value;
  };

  return JSON.stringify(walk(parsed));
}

function toBody(
  raw: string | null | undefined,
): NetworkRecord['requestBody'] | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;

  const byteLength = new Blob([raw]).size;
  const truncated = byteLength > MAX_BODY_BYTES;
  return {
    // Truncating by characters rather than bytes can split a multi-byte
    // sequence, but the value is already unusable as a stub at this size — the
    // flag is what matters, so the dashboard can say why.
    data: truncated ? raw.slice(0, MAX_BODY_BYTES) : raw,
    encoding: 'utf8',
    truncated,
    byteLength,
  };
}

/** Convert one plugin request into the record shape our ingest expects. */
export function toNetworkRecord(
  request: NetworkRequest,
  seq: number,
  sessionStartedAt: number,
): NetworkRecord | null {
  const url = String(request.name ?? '');
  if (!url) return null;

  const status = request.status ?? 0;
  return {
    seq,
    tsOffsetMs: Math.max(0, Math.round(Date.now() - sessionStartedAt)),
    method: (request.method ?? 'GET').toUpperCase(),
    url,
    status,
    requestHeaders: request.requestHeaders ?? {},
    responseHeaders: request.responseHeaders ?? {},
    requestBody: toBody(request.requestBody),
    responseBody: toBody(request.responseBody),
    durationMs: request.duration,
    initiatorType: request.initiatorType,
    // Status 0 means the request never completed — CORS, DNS, offline. Worth
    // recording so replay can reproduce the failure rather than silently
    // succeeding where the real session did not.
    failed: status === 0,
  };
}
