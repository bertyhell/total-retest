import type { Request } from 'express';

/**
 * Work out which origin a request came from.
 *
 * Not as simple as reading the `Origin` header, because browsers omit it
 * entirely on same-origin requests. That is not an edge case here: it is what
 * happens whenever the recorder is served from the same host as the ingest API
 * — which covers the bundled deployment (nginx proxies `/api` alongside the
 * dashboard) and any customer who puts the API behind their own domain.
 * Reading only `Origin` makes those setups look originless and get refused.
 *
 * So we fall back in order:
 *
 *   1. `Origin`  — always present on cross-origin requests, which are the ones
 *                  the whitelist actually exists to police.
 *   2. `Referer` — sent by browsers on same-origin requests under the default
 *                  referrer policy.
 *   3. the request's own origin, reconstructed from the forwarded headers.
 *
 * The third step is safe precisely because it is unreachable for an attacker:
 * a page on another origin always sends `Origin`, so it can never fall through
 * to being treated as same-origin. And the whitelist still applies — the
 * operator must list their own dashboard origin, which is why seeding does.
 */
export function resolveRequestOrigin(request: Request): string | undefined {
  const origin = request.headers.origin;
  if (origin && origin !== 'null') return origin;

  const referer = request.headers.referer;
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      // Malformed Referer; fall through.
    }
  }

  const host = request.headers['x-forwarded-host'] ?? request.headers.host;
  if (!host) return undefined;

  const forwardedProto = request.headers['x-forwarded-proto'];
  const proto =
    (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim() ??
    (request.secure ? 'https' : 'http');

  return `${proto}://${Array.isArray(host) ? host[0] : host}`;
}
