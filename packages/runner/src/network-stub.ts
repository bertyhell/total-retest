import type { BrowserContext, Route } from 'playwright';
import {
  exactMatchKey,
  normalizedMatchKey,
  pathMatchKey,
  pathOnlyMatchKey,
  type NetworkMiss,
  type NetworkMissPolicy,
} from '@total-retest/shared';

/**
 * Replaying the backend from the recording.
 *
 * This is what makes a replay side-effect free: the application talks to the
 * same responses it saw when the session was recorded, so there is no test
 * account to maintain, no fixture data to seed, and no failure caused by a list
 * that gained a row since Tuesday.
 *
 * Matching is a cascade from strict to loose, because a URL is rarely identical
 * between two runs — cache-busting parameters change, and ids may differ.
 * Anything that falls all the way through is reported as a miss rather than
 * silently passed through, since an unmocked call usually means the application
 * gained a request that the recording predates.
 */

export interface StoredResponse {
  method: string;
  url: string;
  normalizedUrl: string;
  pathKey: string;
  ordinal: number;
  status: number;
  responseHeaders: Record<string, string>;
  responseBody: Buffer | null;
  failed: boolean;
}

export interface StubOptions {
  records: StoredResponse[];
  onMiss: NetworkMissPolicy;
  volatileQueryParams: string[];
  patterns: { pattern: string; method?: string }[];
  /**
   * Origin of the deployment under test. Retained for diagnostics; routing is
   * decided by resource type, since a same-origin API call is data and a
   * cross-origin script is still an asset.
   */
  targetOrigin: string;
}

interface Bucket {
  responses: StoredResponse[];
  /** How many have been served, so repeated calls advance through them. */
  consumed: number;
}

export class NetworkStubber {
  private readonly exact = new Map<string, Bucket>();
  private readonly normalized = new Map<string, Bucket>();
  private readonly byPath = new Map<string, Bucket>();
  private readonly byPathOnly = new Map<string, Bucket>();
  private readonly compiledPatterns: { regex: RegExp; method?: string; bucket: Bucket }[] = [];
  private readonly misses = new Map<string, NetworkMiss>();

  constructor(private readonly options: StubOptions) {
    for (const record of options.records) {
      push(this.exact, exactMatchKey(record.method, record.url), record);
      push(this.normalized, normalizedMatchKey(record.method, record.url, options.volatileQueryParams), record);
      push(this.byPath, pathMatchKey(record.method, record.url), record);
      push(this.byPathOnly, pathOnlyMatchKey(record.method, record.url), record);
    }

    for (const { pattern, method } of options.patterns) {
      try {
        const regex = new RegExp(pattern);
        const matching = options.records.filter(
          (record) => regex.test(record.url) && (!method || record.method === method.toUpperCase()),
        );
        if (matching.length > 0) {
          this.compiledPatterns.push({ regex, method: method?.toUpperCase(), bucket: { responses: matching, consumed: 0 } });
        }
      } catch {
        // A malformed pattern from settings must not abort the whole run; the
        // cascade simply loses one optional step.
      }
    }
  }

  async install(context: BrowserContext): Promise<void> {
    await context.route('**/*', (route) => this.handle(route));
  }

  /** Misses accumulated during the replay, for the result record. */
  getMisses(): NetworkMiss[] {
    return [...this.misses.values()];
  }

  /**
   * Decide what a single request gets.
   *
   * The split is by resource type, not by origin: assets — the document, its
   * scripts, styles, fonts and images — must come from the deployment under
   * test, or we would be photographing the old bundle instead of the new one.
   * Everything else is data, and data comes from the recording.
   */
  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const url = request.url();
    const method = request.method().toUpperCase();

    if (isAsset(request.resourceType())) {
      await route.continue();
      return;
    }

    const stubbed = this.take(method, url);
    if (stubbed) {
      await this.fulfill(route, stubbed);
      return;
    }

    await this.handleMiss(route, method, url);
  }

  /**
   * Walk the cascade, consuming one response from the first bucket that hits.
   *
   * Strict to loose, so precision is preferred but an origin change — which
   * happens on every replay against a different deployment — still resolves.
   */
  private take(method: string, url: string): StoredResponse | null {
    return (
      consume(this.exact.get(exactMatchKey(method, url))) ??
      consume(this.normalized.get(normalizedMatchKey(method, url, this.options.volatileQueryParams))) ??
      consume(this.byPath.get(pathMatchKey(method, url))) ??
      consume(this.byPathOnly.get(pathOnlyMatchKey(method, url))) ??
      this.takeByPattern(method, url)
    );
  }

  private takeByPattern(method: string, url: string): StoredResponse | null {
    for (const candidate of this.compiledPatterns) {
      if (candidate.method && candidate.method !== method) continue;
      if (!candidate.regex.test(url)) continue;
      const response = consume(candidate.bucket);
      if (response) return response;
    }
    return null;
  }

  private async fulfill(route: Route, response: StoredResponse): Promise<void> {
    if (response.failed) {
      // The recorded request never completed — CORS, DNS, offline. Reproducing
      // the failure keeps the application on the same code path it took when
      // the session was recorded.
      await route.abort('failed');
      return;
    }

    await route.fulfill({
      status: response.status,
      headers: stripHopByHop(response.responseHeaders),
      body: response.responseBody ?? Buffer.alloc(0),
    });
  }

  private async handleMiss(route: Route, method: string, url: string): Promise<void> {
    // Group misses by method and path so a polled endpoint reports as one
    // finding with a count, rather than hundreds of identical rows.
    const key = pathMatchKey(method, url);
    const existing = this.misses.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      this.misses.set(key, { method, url, count: 1, handledAs: this.options.onMiss });
    }

    switch (this.options.onMiss) {
      case 'passthrough':
        await route.continue();
        return;
      case 'abort':
        await route.abort('failed');
        return;
      case 'empty-200':
        await route.fulfill({
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: '{}',
        });
        return;
    }
  }
}

function push(map: Map<string, Bucket>, key: string, record: StoredResponse): void {
  const bucket = map.get(key);
  if (bucket) bucket.responses.push(record);
  else map.set(key, { responses: [record], consumed: 0 });
}

/**
 * Serve the next unused response from a bucket.
 *
 * Repeated identical requests get their recorded responses in order, so an
 * endpoint that was polled while a job progressed replays that progression
 * instead of returning the first response forever. Once exhausted the last
 * response repeats, which is the right behaviour for a page that polls more
 * times during replay than it did while being recorded.
 */
function consume(bucket: Bucket | undefined): StoredResponse | null {
  if (!bucket || bucket.responses.length === 0) return null;
  const index = Math.min(bucket.consumed, bucket.responses.length - 1);
  bucket.consumed += 1;
  return bucket.responses[index] ?? null;
}

function isAsset(resourceType: string): boolean {
  return ['document', 'stylesheet', 'script', 'image', 'font', 'media', 'manifest'].includes(
    resourceType,
  );
}

/**
 * Drop headers that describe the original transport rather than the payload.
 *
 * `content-encoding: gzip` is the important one: bodies are stored decoded, so
 * echoing it back makes the browser try to gunzip plain text and fail. The
 * length headers are recomputed by Playwright.
 */
function stripHopByHop(headers: Record<string, string>): Record<string, string> {
  const drop = new Set([
    'content-encoding',
    'content-length',
    'transfer-encoding',
    'connection',
    'keep-alive',
  ]);
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!drop.has(name.toLowerCase())) result[name] = value;
  }
  return result;
}
