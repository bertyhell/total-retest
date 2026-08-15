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

/** Requests the recorder makes itself, which must never be recorded. */
export const INGEST_PATH_PREFIX = '/api/ingest';

export interface TransportOptions {
  ingestUrl: string;
  projectKey: string;
  onFatal: (reason: string) => void;
}

export class Transport {
  private sessionId: string | null = null;
  private stepQueue: unknown[] = [];
  private networkQueue: unknown[] = [];
  private rrwebQueue: unknown[] = [];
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
    if (this.stepQueue.length >= MAX_STEPS_PER_BATCH) void this.flush();
  }

  pushNetwork(record: unknown): void {
    this.networkQueue.push(record);
    if (this.networkQueue.length >= MAX_NETWORK_PER_BATCH) void this.flush();
  }

  pushRrwebEvent(event: unknown): void {
    this.rrwebQueue.push(event);
    if (this.rrwebQueue.length >= MAX_RRWEB_EVENTS_PER_CHUNK) void this.flushRrweb();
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
   */
  async flush(): Promise<void> {
    if (!this.sessionId || this.inFlight) return;
    if (this.stepQueue.length === 0 && this.networkQueue.length === 0) {
      await this.flushRrweb();
      return;
    }

    const steps = this.stepQueue;
    const network = this.networkQueue;
    this.stepQueue = [];
    this.networkQueue = [];

    this.inFlight = true;
    try {
      const sent = await this.post('/events', { sessionId: this.sessionId, steps, network });
      if (!sent) {
        // Put them back so a transient failure does not lose the session. The
        // server deduplicates on (session_id, seq), so re-sending is safe.
        this.stepQueue = steps.concat(this.stepQueue);
        this.networkQueue = network.concat(this.networkQueue);
      }
    } finally {
      this.inFlight = false;
    }

    await this.flushRrweb();
  }

  private async flushRrweb(): Promise<void> {
    if (!this.sessionId || this.rrwebQueue.length === 0) return;

    const events = this.rrwebQueue;
    this.rrwebQueue = [];
    const chunkIndex = this.rrwebChunkIndex++;

    const sent = await this.post('/rrweb', { sessionId: this.sessionId, chunkIndex, events });
    if (!sent) {
      // Playback data is worth strictly less than replay data: if the DOM
      // stream cannot be delivered we drop the chunk rather than let it grow
      // without bound in a long-lived tab. The session stays fully replayable.
      this.rrwebChunkIndex = chunkIndex;
    }
  }

  /**
   * Last-gasp flush on page hide.
   *
   * `sendBeacon` is the only thing browsers reliably deliver during unload —
   * a fetch is routinely cancelled mid-navigation. It cannot set custom
   * headers, so the project key travels as a query parameter here. That is
   * fine: the key is public, and the origin check is what authorises the write.
   */
  flushOnUnload(reason: string): void {
    if (!this.sessionId || typeof navigator.sendBeacon !== 'function') return;

    const query = `?key=${encodeURIComponent(this.options.projectKey)}`;

    if (this.stepQueue.length > 0 || this.networkQueue.length > 0) {
      navigator.sendBeacon(
        `${this.options.ingestUrl}${INGEST_PATH_PREFIX}/events${query}`,
        blob({ sessionId: this.sessionId, steps: this.stepQueue, network: this.networkQueue }),
      );
      this.stepQueue = [];
      this.networkQueue = [];
    }

    if (this.rrwebQueue.length > 0) {
      navigator.sendBeacon(
        `${this.options.ingestUrl}${INGEST_PATH_PREFIX}/rrweb${query}`,
        blob({
          sessionId: this.sessionId,
          chunkIndex: this.rrwebChunkIndex++,
          events: this.rrwebQueue,
        }),
      );
      this.rrwebQueue = [];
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
