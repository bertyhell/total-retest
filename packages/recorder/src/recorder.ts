import { record } from '@rrweb/record';
import { getRecordConsolePlugin } from '@rrweb/rrweb-plugin-console-record';
import { getRecordNetworkPlugin, PLUGIN_NAME as NETWORK_PLUGIN } from '@rrweb/rrweb-plugin-network-record';
import type { eventWithTime, NetworkData } from '@rrweb/types';
import { uuid, type RecorderConfig } from './config.js';
import { captureFontFaces, FONT_FACE_EVENT_TAG } from './fonts.js';
import { StepCollector, type SessionStep } from './steps.js';
import { Transport, INGEST_PATH_PREFIX } from './transport.js';
import { buildTransformRequestFn, toNetworkRecord } from './network.js';

/** rrweb's EventType.Plugin. Inlined to avoid pulling in the enum at runtime. */
const PLUGIN_EVENT_TYPE = 6;

/**
 * Take a fresh full DOM snapshot this often.
 *
 * Playback can only start from a snapshot, so without periodic checkouts
 * seeking into a long session would mean replaying every mutation from the
 * beginning. One a minute keeps seeking responsive without bloating the stream.
 */
const SNAPSHOT_INTERVAL_MS = 60_000;

export interface TotalRetestApi {
  readonly isRunningAsTest: boolean;
  /**
   * True once the handshake has succeeded and events are being captured.
   *
   * Recording cannot begin until the server confirms this origin is
   * whitelisted, so there is a short window after page load where the recorder
   * exists but is not yet listening. A human never notices it; an automated
   * script types straight through it and loses its first interactions, which is
   * exactly how this was found. Integration tests should wait on this.
   */
  readonly isRecording: boolean;
  start(options?: { label?: string }): Promise<void>;
  stop(reason?: string): Promise<void>;
  pause(): void;
  resume(): void;
  recordCustomEvent(event: { type: string; payload?: unknown }): void;
  recordCustomValues(values: Record<string, unknown>): void;
  getCustomValues(): Record<string, unknown>;
}

export class Recorder implements TotalRetestApi {
  readonly isRunningAsTest: boolean;

  private readonly transport: Transport;
  private collector: StepCollector | null = null;
  private stopRrweb: (() => void) | undefined;
  private customValues: Record<string, unknown> = {};
  private networkSeq = 0;
  private startedAt = Date.now();
  private running = false;
  private disabledReason: string | null = null;

  /** See TotalRetestApi.isRecording. */
  get isRecording(): boolean {
    return this.running;
  }

  constructor(private readonly config: RecorderConfig) {
    this.isRunningAsTest = config.isRunningAsTest;
    this.transport = new Transport({
      ingestUrl: config.ingestUrl,
      projectKey: config.projectKey,
      onFatal: (reason) => {
        this.disabledReason = reason;
        console.info(`[total-retest] not recording: ${reason}`);
      },
    });
  }

  /**
   * Begin a session.
   *
   * Nothing is captured before the handshake returns — that is the recorder's
   * half of the whitelist, and it fails closed. Requests that happened during
   * the handshake are not lost: rrweb's network plugin backfills them from the
   * Performance timeline via `recordInitialRequests`.
   */
  async start(options?: { label?: string }): Promise<void> {
    if (this.running || this.disabledReason) return;

    const serverConfig = await this.transport.handshake();
    if (!serverConfig) return;

    // Sampling is decided once per session, not per event, so a sampled
    // session is complete rather than full of holes.
    if (Math.random() > serverConfig.sampleRate) {
      this.disabledReason = 'excluded by sampling';
      return;
    }

    const maskSelectors = [...serverConfig.maskSelectors, ...this.config.maskSelectors];
    this.startedAt = Date.now();

    const sessionId = await this.transport.startSession({
      clientSessionId: uuid(),
      label: options?.label,
      environment: {
        url: location.href,
        userAgent: navigator.userAgent,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio || 1,
        locale: navigator.language || 'en-US',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      },
      initialState: this.captureInitialState(),
    });
    if (!sessionId) {
      this.disabledReason = 'server declined to start a session';
      return;
    }

    this.running = true;
    this.transport.start(sessionId);

    this.collector = new StepCollector({
      maskSelectors,
      onStep: (step: SessionStep) => this.transport.pushStep(step),
    });
    this.collector.attach();

    this.startRrweb(maskSelectors, serverConfig.redactBodyKeys, serverConfig.ignoreUrlPrefixes);
    this.attachUnloadHandlers();
  }

  private startRrweb(
    maskSelectors: string[],
    redactBodyKeys: string[],
    ignoreUrlPrefixes: string[],
  ): void {
    const transformRequestFn = buildTransformRequestFn({
      // Always exclude our own endpoints, whatever the server said: recording
      // our own uploads would make each batch larger than the last.
      ignoreUrlPrefixes: [`${this.config.ingestUrl}${INGEST_PATH_PREFIX}`, ...ignoreUrlPrefixes],
      redactBodyKeys,
    });

    this.stopRrweb = record({
      emit: (event: eventWithTime) => this.onRrwebEvent(event),
      checkoutEveryNms: SNAPSHOT_INTERVAL_MS,
      // Inline stylesheets so playback renders without reaching back to an
      // origin that may have redeployed since.
      inlineStylesheet: true,
      maskAllInputs: false,
      maskInputOptions: { password: true },
      maskTextSelector: maskSelectors.length > 0 ? maskSelectors.join(',') : undefined,
      blockClass: 'tr-block',
      ignoreClass: 'tr-ignore',
      sampling: { mousemove: 50, scroll: 150 },
      plugins: [
        getRecordNetworkPlugin({
          initiatorTypes: ['fetch', 'xmlhttprequest'],
          recordHeaders: true,
          recordBody: true,
          // Recovers requests that completed before this call, which is most of
          // a page load. Without it a replay would start with unstubbed calls.
          recordInitialRequests: true,
          transformRequestFn,
        }),
        getRecordConsolePlugin({ level: ['error', 'warn'], lengthThreshold: 1000 }),
      ],
    });

    // Fire-and-forget: downloading font files must never hold up recording, and
    // a replay that misses them is degraded, not broken.
    void this.captureFonts();
  }

  /**
   * Ship the site's web fonts along with the recording.
   *
   * Replay cannot fetch them from the recorded origin itself — see fonts.ts for
   * why — so they ride in the DOM stream as data: URIs. Sent as one event per
   * face to keep any single chunk small.
   */
  private async captureFonts(): Promise<void> {
    try {
      const faces = await captureFontFaces();
      for (const css of faces) {
        if (!this.running) return;
        record.addCustomEvent(FONT_FACE_EVENT_TAG, { css });
      }
    } catch {
      // Typography is cosmetic. A recording without it is still worth keeping.
    }
  }

  /**
   * Split rrweb's stream in two.
   *
   * Network plugin events are pulled out and sent to the network endpoint,
   * because replay stubs responses from them and must not have to load
   * megabytes of DOM deltas to do it. Everything else is playback data.
   */
  private onRrwebEvent(event: eventWithTime): void {
    const isPluginEvent = event.type === PLUGIN_EVENT_TYPE;
    const pluginName = isPluginEvent
      ? (event.data as unknown as { plugin?: string }).plugin
      : undefined;

    if (pluginName === NETWORK_PLUGIN) {
      const payload = (event.data as unknown as { payload?: NetworkData }).payload;
      for (const request of payload?.requests ?? []) {
        const record = toNetworkRecord(request, this.networkSeq++, this.startedAt);
        if (record) this.transport.pushNetwork(record);
      }
      return;
    }

    this.transport.pushRrwebEvent(event);
  }

  private captureInitialState(): {
    localStorage: Record<string, string>;
    sessionStorage: Record<string, string>;
    cookies: { name: string; value: string }[];
  } {
    return {
      localStorage: readStorage(() => window.localStorage),
      sessionStorage: readStorage(() => window.sessionStorage),
      // Only non-httpOnly cookies are visible here, which is the point: the
      // ones we cannot see are the ones that should not be replayed anyway.
      cookies: document.cookie
        .split(';')
        .map((pair) => pair.trim())
        .filter(Boolean)
        .map((pair) => {
          const separator = pair.indexOf('=');
          return separator === -1
            ? { name: pair, value: '' }
            : { name: pair.slice(0, separator), value: pair.slice(separator + 1) };
        }),
    };
  }

  private attachUnloadHandlers(): void {
    // `pagehide` rather than `beforeunload`: it fires for back/forward cache
    // navigations too, which `unload` misses entirely on mobile Safari.
    window.addEventListener('pagehide', () => this.transport.flushOnUnload('pagehide'));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.transport.flush();
    });
  }

  async stop(reason = 'explicit'): Promise<void> {
    if (!this.running) return;
    this.running = false;

    this.collector?.dispose();
    this.collector = null;
    this.stopRrweb?.();
    this.stopRrweb = undefined;

    await this.transport.end(reason, this.customValues);
  }

  pause(): void {
    this.collector?.pause();
  }

  resume(): void {
    this.collector?.resume();
  }

  recordCustomEvent(event: { type: string; payload?: unknown }): void {
    this.collector?.recordCustom(event.type, event.payload);
  }

  recordCustomValues(values: Record<string, unknown>): void {
    this.customValues = { ...this.customValues, ...values };
  }

  getCustomValues(): Record<string, unknown> {
    return { ...this.customValues };
  }
}

/**
 * Read a Storage area defensively.
 *
 * Access throws outright when cookies are blocked or the page is in a
 * partitioned third-party context, and that must not stop the session.
 */
function readStorage(get: () => Storage): Record<string, string> {
  const result: Record<string, string> = {};
  try {
    const storage = get();
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key === null) continue;
      const value = storage.getItem(key);
      if (value !== null) result[key] = value;
    }
  } catch {
    // Storage unavailable; an empty starting state is still replayable.
  }
  return result;
}
