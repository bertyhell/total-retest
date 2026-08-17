/**
 * Getting recorded data to the server without getting in the host page's way.
 *
 * Three rules shape this file:
 *  - never throw into the host application;
 *  - never block navigation; and
 *  - never let the DOM stream, which is orders of magnitude larger, delay the
 *    step stream that replay actually depends on.
 */

const FLUSH_INTERVAL_MS = 5_000;
const MAX_STEPS_PER_BATCH = 500;
const MAX_NETWORK_PER_BATCH = 200;
const MAX_RRWEB_EVENTS_PER_CHUNK = 2_000;

/**
 * Byte budgets, mirroring MAX_INGEST_BODY_BYTES on the API.
 *
 * Item counts cannot bound a request on their own: a single network body may
 * be 256KB, and a single rrweb full snapshot carrying inlined fonts runs to
 * megabytes, so a chunk well under 2000 events can still be far past what the
 * server accepts. Every queued item is measured and a flush takes only what
 * fits, splitting across requests when it must.
 *
 * REQUEST_BYTES leaves room under the server's 8MB limit for JSON overhead and
 * for multi-byte characters, which are measured here as one byte each.
 */
const REQUEST_BYTES = 6 * 1024 * 1024;
/** Flush early once a queue passes this, rather than waiting for the timer. */
const FLUSH_BYTES = 1024 * 1024;
/** Browsers reject a `sendBeacon` payload over roughly 64KB. */
const BEACON_BYTES = 60 * 1024;

/** Requests the recorder makes itself, which must never be recorded. */
export const INGEST_PATH_PREFIX = '/api/ingest';

export interface TransportOptions {
  ingestUrl: string;
  projectKey: string;
  onFatal: (reason: string) => void;
}

export class Transport {
  private sessionId: string | null = null;
  private stepQueue = new SizedQueue();
  private networkQueue = new SizedQueue();
  private rrwebQueue = new SizedQueue();
  private rrwebChunkIndex = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;

  constructor(private readonly options: TransportOptions) {}

  get url(): string {
    return this.options.ingestUrl;
  }

  start(sessionId: string): void {
    this.sessionId = sessionId;
    this.timer ??= setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  pushStep(step: unknown): void {
    this.stepQueue.push(step);
    if (this.stepQueue.length >= MAX_STEPS_PER_BATCH || this.stepQueue.byteLength >= FLUSH_BYTES) {
      void this.flush();
    }
  }

  pushNetwork(record: unknown): void {
    this.networkQueue.push(record);
    if (
      this.networkQueue.length >= MAX_NETWORK_PER_BATCH ||
      this.networkQueue.byteLength >= FLUSH_BYTES
    ) {
      void this.flush();
    }
  }

  pushRrwebEvent(event: unknown): void {
    this.rrwebQueue.push(event);
    if (
      this.rrwebQueue.length >= MAX_RRWEB_EVENTS_PER_CHUNK ||
      this.rrwebQueue.byteLength >= FLUSH_BYTES
    ) {
      void this.flushRrweb();
    }
  }

  /**
   * The handshake, and the first of the recorder's three whitelist layers.
   *
   * Fails closed: any non-ok response, any network error, or an `originAllowed`
   * of false all mean "do not record". The server enforces the same rule
   * independently, so a patched recorder gains nothing by lying here — this
   * layer exists to stop an unauthorised page from *sending* data at all.
   */
  async handshake(): Promise<{
    websiteId: string;
    sampleRate: number;
    maskSelectors: string[];
    redactBodyKeys: string[];
    ignoreUrlPrefixes: string[];
  } | null> {
    try {
      const response = await fetch(
        `${this.options.ingestUrl}${INGEST_PATH_PREFIX}/config?key=${encodeURIComponent(this.options.projectKey)}`,
        { method: 'GET', credentials: 'omit', mode: 'cors' },
      );
      if (!response.ok) {
        this.options.onFatal(`handshake returned ${response.status}`);
        return null;
      }

      const config = (await response.json()) as {
        websiteId: string;
        originAllowed: boolean;
        sampleRate: number;
        maskSelectors: string[];
        redactBodyKeys: string[];
        ignoreUrlPrefixes: string[];
      };

      if (!config.originAllowed) {
        console.warn(`[total-retest]: website "${location.origin}" not whitelisted, disabling recording`);
        this.options.onFatal(`${location.origin} is not whitelisted for this project`);
        return null;
      }
      return config;
    } catch (error) {
      this.options.onFatal(`handshake failed: ${String(error)}`);
      return null;
    }
  }

  async startSession(payload: unknown): Promise<string | null> {
    const response = await this.post('/session', payload);
    if (!response) return null;
    const body = response as { sessionId?: string; recording?: boolean };
    if (!body.sessionId || body.recording === false) return null;
    return body.sessionId;
  }

  /**
   * Send whatever is queued.
   *
   * Steps and network go together because the dashboard timeline interleaves
   * them; rrweb goes separately so a heavy DOM stream cannot delay replay data.
   * Overlapping flushes are skipped rather than queued — the next tick will
   * pick up whatever accumulated.
   *
   * A backlog too big for one body is sent as several requests rather than
   * held back, so a burst of large network bodies drains at the same tick.
   */
  async flush(): Promise<void> {
    if (!this.sessionId || this.inFlight) return;

    this.inFlight = true;
    try {
      while (this.stepQueue.length > 0 || this.networkQueue.length > 0) {
        const steps = this.stepQueue.take(REQUEST_BYTES, MAX_STEPS_PER_BATCH);
        // Network gets whatever budget the steps left. Steps come first because
        // replay depends on them; network records only stub the calls they make.
        const network = this.networkQueue.take(
          REQUEST_BYTES - steps.bytes,
          MAX_NETWORK_PER_BATCH,
          // A record larger than the remaining budget still has to go out on
          // its own eventually, or it would sit at the head of the queue.
          steps.items.length === 0,
        );

        const sent = await this.post('/events', {
          sessionId: this.sessionId,
          steps: steps.items,
          network: network.items,
        });
        if (!sent) {
          // Put them back so a transient failure does not lose the session. The
          // server deduplicates on (session_id, seq), so re-sending is safe.
          this.stepQueue.restore(steps);
          this.networkQueue.restore(network);
          break;
        }
      }
    } finally {
      this.inFlight = false;
    }

    await this.flushRrweb();
  }

  private async flushRrweb(): Promise<void> {
    while (this.sessionId && this.rrwebQueue.length > 0) {
      const events = this.rrwebQueue.take(REQUEST_BYTES, MAX_RRWEB_EVENTS_PER_CHUNK);
      const chunkIndex = this.rrwebChunkIndex++;

      const sent = await this.post('/rrweb', {
        sessionId: this.sessionId,
        chunkIndex,
        events: events.items,
      });
      if (!sent) {
        // Playback data is worth strictly less than replay data: if the DOM
        // stream cannot be delivered we drop what is queued rather than let it
        // grow without bound in a long-lived tab. The session stays replayable.
        this.rrwebChunkIndex = chunkIndex;
        this.rrwebQueue.clear();
        return;
      }
    }
  }

  /**
   * Last-gasp flush on page hide.
   *
   * `sendBeacon` is the only thing browsers reliably deliver during unload —
   * a fetch is routinely cancelled mid-navigation. It cannot set custom
   * headers, so the project key travels as a query parameter here. That is
   * fine: the key is public, and the origin check is what authorises the write.
   *
   * A beacon over roughly 64KB is refused outright, so each one carries as much
   * of the tail as fits and the rest is lost — which is what happens anyway
   * once the page is gone.
   */
  flushOnUnload(reason: string): void {
    if (!this.sessionId || typeof navigator.sendBeacon !== 'function') return;

    const query = `?key=${encodeURIComponent(this.options.projectKey)}`;

    if (this.stepQueue.length > 0 || this.networkQueue.length > 0) {
      const steps = this.stepQueue.take(BEACON_BYTES, MAX_STEPS_PER_BATCH, false);
      const network = this.networkQueue.take(
        BEACON_BYTES - steps.bytes,
        MAX_NETWORK_PER_BATCH,
        false,
      );
      navigator.sendBeacon(
        `${this.options.ingestUrl}${INGEST_PATH_PREFIX}/events${query}`,
        blob({ sessionId: this.sessionId, steps: steps.items, network: network.items }),
      );
      this.stepQueue.clear();
      this.networkQueue.clear();
    }

    if (this.rrwebQueue.length > 0) {
      const events = this.rrwebQueue.take(BEACON_BYTES, MAX_RRWEB_EVENTS_PER_CHUNK, false);
      navigator.sendBeacon(
        `${this.options.ingestUrl}${INGEST_PATH_PREFIX}/rrweb${query}`,
        blob({
          sessionId: this.sessionId,
          chunkIndex: this.rrwebChunkIndex++,
          events: events.items,
        }),
      );
      this.rrwebQueue.clear();
    }

    navigator.sendBeacon(
      `${this.options.ingestUrl}${INGEST_PATH_PREFIX}/end${query}`,
      blob({ sessionId: this.sessionId, reason }),
    );
  }

  async end(reason: string, customValues?: Record<string, unknown>): Promise<void> {
    await this.flush();
    await this.post('/end', { sessionId: this.sessionId, reason, customValues });
    this.stop();
  }

  private async post(path: string, payload: unknown): Promise<unknown | null> {
    try {
      const response = await fetch(`${this.options.ingestUrl}${INGEST_PATH_PREFIX}${path}`, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          'x-tr-project-key': this.options.projectKey,
        },
        body: JSON.stringify(payload),
        // Recording is never more important than the page it is recording.
        keepalive: false,
      });
      if (!response.ok) return null;
      return await response.json().catch(() => ({}));
    } catch {
      return null;
    }
  }
}

function blob(payload: unknown): Blob {
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

/** A batch taken off a queue, kept with its sizes so it can be put back. */
export interface Batch {
  items: unknown[];
  sizes: number[];
  bytes: number;
}

/**
 * A send queue that knows how big it is.
 *
 * Each item is measured once, when it is queued, so taking a batch that fits a
 * request is a running total rather than a second pass over the data.
 */
export class SizedQueue {
  private items: unknown[] = [];
  private sizes: number[] = [];
  private total = 0;

  get length(): number {
    return this.items.length;
  }

  get byteLength(): number {
    return this.total;
  }

  push(item: unknown): void {
    const size = measure(item);
    // An item no request could carry would sit at the head of the queue and
    // block everything behind it, so it never gets queued in the first place.
    if (size === null || size > REQUEST_BYTES) return;

    this.items.push(item);
    this.sizes.push(size);
    this.total += size;
  }

  /**
   * Take the longest prefix that fits.
   *
   * With `allowOverflow`, a single item larger than the budget is taken on its
   * own rather than stalling — the caller has already bounded it to something
   * one request can carry.
   */
  take(budget: number, maxItems: number, allowOverflow = true): Batch {
    let count = 0;
    let bytes = 0;
    while (count < this.items.length && count < maxItems) {
      const next = bytes + this.sizes[count]!;
      if (next > budget && !(count === 0 && allowOverflow)) break;
      bytes = next;
      count++;
    }

    const batch = { items: this.items.splice(0, count), sizes: this.sizes.splice(0, count), bytes };
    this.total -= bytes;
    return batch;
  }

  /** Put an unsent batch back at the front, keeping the queue in order. */
  restore(batch: Batch): void {
    this.items = batch.items.concat(this.items);
    this.sizes = batch.sizes.concat(this.sizes);
    this.total += batch.bytes;
  }

  clear(): void {
    this.items = [];
    this.sizes = [];
    this.total = 0;
  }
}

/**
 * Serialised size of an item, or null if it cannot be sent at all.
 *
 * Counts UTF-16 units rather than bytes, so multi-byte text is undercounted;
 * the gap between REQUEST_BYTES and the server's limit covers that.
 */
function measure(item: unknown): number | null {
  try {
    return JSON.stringify(item)?.length ?? null;
  } catch {
    // A value rrweb handed us that will not serialise — a circular reference,
    // a BigInt — would fail the whole request, not just itself.
    return null;
  }
}
