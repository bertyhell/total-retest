import { gzipSync } from 'node:zlib';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  insertNetworkRecords,
  insertSteps,
  maybeOne,
  nextOrdinals,
  refreshSessionCounts,
  rrwebInsert,
  sessionEnd,
  sessionInsert,
  websiteFindByProjectKey,
  withTransaction,
  type NetworkRow,
  type Pool,
  type StepRow,
} from '@total-retest/db';
import {
  DEFAULT_WEBSITE_SETTINGS,
  MIN_STEPS_FOR_FLOW,
  WebsiteSettings,
  normalizedMatchKey,
  normalizeUrl,
  pathMatchKey,
  type EndSessionRequest,
  type IngestConfigResponse,
  type IngestEventsRequest,
  type IngestRrwebRequest,
  type NetworkRecord,
  type SessionStep,
  type StartSessionRequest,
} from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';
import { AppConfig } from '../config/app-config';
import { parseJsonb } from '../common/zod.pipe';
import { OriginAllowlistService } from '../websites/origin-allowlist.service';
import { TriageService } from '../ai/triage.service';

@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly allowlist: OriginAllowlistService,
    private readonly config: AppConfig,
    private readonly triage: TriageService,
  ) {}

  /**
   * The recorder's handshake.
   *
   * Deliberately answers even for an unknown project key, with
   * `originAllowed: false` — telling an unauthorised caller *why* it was
   * refused would let anyone probe for valid keys. The recorder treats any
   * negative answer identically and disables itself.
   */
  async config_(projectKey: string, origin: string | undefined): Promise<IngestConfigResponse> {
    const websiteId = await this.allowlist.resolve(projectKey, origin);
    if (!websiteId) {
      return {
        websiteId: '00000000-0000-4000-8000-000000000000',
        originAllowed: false,
        sampleRate: 0,
        maskSelectors: [],
        redactBodyKeys: [],
        ignoreUrlPrefixes: [],
      };
    }

    const settings = await this.settingsFor(projectKey);
    return {
      websiteId,
      originAllowed: true,
      sampleRate: settings.sampleRate,
      maskSelectors: settings.recorderMaskSelectors,
      redactBodyKeys: settings.recorderRedactBodyKeys,
      // Always tell the recorder to skip our own endpoints, so it cannot end
      // up recording its own uploads.
      ignoreUrlPrefixes: [`${this.config.publicApiUrl}/api/ingest`],
    };
  }

  async startSession(
    websiteId: string,
    body: StartSessionRequest,
    ip: string | undefined,
  ): Promise<{ sessionId: string; recording: boolean }> {
    const row = await maybeOne(this.pool, (client) =>
      sessionInsert(client, {
        websiteId,
        clientSessionId: body.clientSessionId,
        label: body.label ?? null,
        environment: body.environment,
        initialState: body.initialState,
        ingestIp: ip ?? null,
      }),
    );
    if (!row) throw new Error('Session insert returned no row');
    return { sessionId: row.id, recording: true };
  }

  /**
   * Persist a batch of steps and network records.
   *
   * Both go in one transaction so a session's timeline can never be half
   * written. The session id is verified against the authorised website first:
   * without that check a caller could post a valid-looking body naming another
   * website's session.
   */
  async ingestEvents(websiteId: string, body: IngestEventsRequest): Promise<number> {
    await this.assertSessionBelongsTo(websiteId, body.sessionId);

    return withTransaction(this.pool, async (client) => {
      let stored = 0;

      if (body.steps.length > 0) {
        stored += await insertSteps(client, body.sessionId, body.steps.map(toStepRow));
      }

      if (body.network.length > 0) {
        // Ordinals continue from what is already persisted, so a polled
        // endpoint replays its changing responses in the order they arrived
        // rather than returning the first one forever.
        const ordinals = await nextOrdinals(client, body.sessionId);
        const rows = body.network.map((record) => toNetworkRow(record, ordinals));
        stored += await insertNetworkRecords(client, body.sessionId, rows);
      }

      await refreshSessionCounts(client, body.sessionId);
      return stored;
    });
  }

  /**
   * Persist a chunk of the rrweb DOM stream.
   *
   * Gzipped before storage: DOM deltas compress by roughly an order of
   * magnitude, and this data is written constantly but read only when somebody
   * opens the session player.
   */
  async ingestRrweb(websiteId: string, body: IngestRrwebRequest): Promise<number> {
    await this.assertSessionBelongsTo(websiteId, body.sessionId);
    if (body.events.length === 0) return 0;

    const raw = Buffer.from(JSON.stringify(body.events), 'utf8');
    const compressed = gzipSync(raw);

    await maybeOne(this.pool, (client) =>
      rrwebInsert(client, {
        sessionId: body.sessionId,
        chunkIndex: body.chunkIndex,
        // TypeSQL types a bytea parameter as ArrayBuffer, but node-postgres
        // serialises bytea from a Buffer — an ArrayBuffer would be rejected at
        // runtime. The value here is correct; only the generated type is not.
        events: compressed as unknown as ArrayBuffer,
        eventCount: body.events.length,
        byteLength: raw.byteLength,
      }),
    );

    await refreshSessionCounts(this.pool, body.sessionId);
    return body.events.length;
  }

  /**
   * Close a session.
   *
   * A session with too few steps is marked `discarded` rather than `complete`:
   * a page load with one stray click is not a user journey, and letting it
   * through would fill the triage queue with noise.
   */
  async endSession(websiteId: string, body: EndSessionRequest): Promise<void> {
    await this.assertSessionBelongsTo(websiteId, body.sessionId);

    const row = await maybeOne(this.pool, (client) =>
      sessionEnd(
        client,
        {
          status: 'complete',
          endReason: body.reason,
          customValues: body.customValues ?? null,
        },
        { id: body.sessionId },
      ),
    );

    if (row && row.step_count < MIN_STEPS_FOR_FLOW) {
      await maybeOne(this.pool, (client) =>
        sessionEnd(
          client,
          { status: 'discarded', endReason: body.reason, customValues: body.customValues ?? null },
          { id: body.sessionId },
        ),
      );
      this.logger.debug(
        `Session ${body.sessionId} discarded: ${row.step_count} steps is below the ${MIN_STEPS_FOR_FLOW} needed for a flow`,
      );
      return;
    }

    // Triage runs detached. It may call out to a language model, which on CPU
    // can take tens of seconds — and the recorder is often mid-unload by now,
    // with a sendBeacon request nobody is waiting on. Making the browser wait
    // for a verdict it will never read would be pure latency.
    void this.triage.triage(body.sessionId).catch((error: unknown) => {
      this.logger.warn(`Background triage failed for ${body.sessionId}: ${String(error)}`);
    });
  }

  private async settingsFor(projectKey: string): Promise<WebsiteSettings> {
    const [row] = await websiteFindByProjectKey(this.pool, { projectKey });
    return parseJsonb(
      WebsiteSettings,
      row?.settings ?? DEFAULT_WEBSITE_SETTINGS,
      'website settings',
    );
  }

  /**
   * Confirm a session id belongs to the website the caller is authorised for.
   *
   * The guard authorises an origin against a website; this closes the gap
   * between that and the session id in the request body, which the client
   * chooses. Without it, a whitelisted origin could append steps to any
   * session in the system.
   */
  private async assertSessionBelongsTo(websiteId: string, sessionId: string): Promise<void> {
    const { rows } = await this.pool.query<{ website_id: string }>(
      'SELECT website_id FROM sessions WHERE id = $1',
      [sessionId],
    );
    if (rows[0]?.website_id !== websiteId) {
      // Same message whether the session is missing or belongs elsewhere, so
      // the response cannot confirm that some other session exists.
      throw new NotFoundException('Unknown session');
    }
  }
}

function toStepRow(step: SessionStep): StepRow {
  return {
    seq: step.seq,
    tsOffsetMs: step.tsOffsetMs,
    type: step.type,
    target: step.target ? JSON.stringify(step.target) : null,
    value: step.value ?? null,
    meta: JSON.stringify(step.meta ?? {}),
  };
}

function toNetworkRow(record: NetworkRecord, ordinals: Map<string, number>): NetworkRow {
  const normalizedUrl = normalizeUrl(record.url);
  const key = normalizedMatchKey(record.method, record.url);

  // Consume an ordinal per identical request, continuing across batches.
  const ordinal = ordinals.get(key) ?? 0;
  ordinals.set(key, ordinal + 1);

  return {
    seq: record.seq,
    tsOffsetMs: record.tsOffsetMs,
    method: record.method,
    url: record.url,
    normalizedUrl,
    pathKey: pathMatchKey(record.method, record.url),
    ordinal,
    status: record.status,
    statusText: record.statusText ?? null,
    requestHeaders: JSON.stringify(record.requestHeaders ?? {}),
    responseHeaders: JSON.stringify(record.responseHeaders ?? {}),
    requestBody: decodeBody(record.requestBody),
    requestBodyTruncated: record.requestBody?.truncated ?? false,
    requestBodyBytes: record.requestBody?.byteLength ?? null,
    responseBody: decodeBody(record.responseBody),
    responseBodyTruncated: record.responseBody?.truncated ?? false,
    responseBodyBytes: record.responseBody?.byteLength ?? null,
    durationMs: record.durationMs ?? null,
    initiatorType: record.initiatorType ?? null,
    failed: record.failed,
  };
}

/** Store bodies as raw bytes so the runner can serve them back verbatim. */
function decodeBody(body: NetworkRecord['requestBody']): Buffer | null {
  if (!body) return null;
  return Buffer.from(body.data, body.encoding === 'base64' ? 'base64' : 'utf8');
}
