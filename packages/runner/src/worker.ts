import { chromium, type Browser } from 'playwright';
import {
  baselineCurrentForFlow,
  baselineInsert,
  claimNextRun,
  flowFindById,
  flowListRunnable,
  maybeOne,
  networkListBySession,
  resultInsert,
  runFinish,
  runReleaseStaleLocks,
  screenshotInsert,
  sessionFindById,
  stepListBySession,
  websiteFindById,
  type Pool,
} from '@total-retest/db';
import {
  DEFAULT_WEBSITE_SETTINGS,
  InitialState,
  RecordingEnvironment,
  SessionStep,
  WebsiteSettings,
  type ResultStatus,
} from '@total-retest/shared';
import { replayFlow, type FlowInput } from './replay.js';
import { readScreenshot, screenshotPath, writeScreenshot } from './screenshot.js';
import type { StoredResponse } from './network-stub.js';

export interface WorkerOptions {
  pool: Pool;
  screenshotDir: string;
  concurrency: number;
  pollIntervalMs: number;
  flowTimeoutMs: number;
  runnerId: string;
  log: (message: string) => void;
}

/**
 * A run's worth of work, claimed from the Postgres queue.
 *
 * There is no broker: `FOR UPDATE SKIP LOCKED` lets several runner containers
 * share one queue, each skipping rows another has locked rather than blocking
 * behind them. That keeps the deployment to a database and two services.
 */
export class RunWorker {
  private browser: Browser | null = null;
  private stopping = false;

  constructor(private readonly options: WorkerOptions) {}

  async start(): Promise<void> {
    this.browser = await chromium.launch({
      args: [
        // Containers get a small default /dev/shm, and Chromium crashes on
        // large pages without this.
        '--disable-dev-shm-usage',
        // Both are rendering nondeterminism we would otherwise photograph.
        '--force-color-profile=srgb',
        '--font-render-hinting=none',
        '--disable-lcd-text',
        '--hide-scrollbars',
      ],
    });
    this.options.log(`runner ${this.options.runnerId} ready`);

    while (!this.stopping) {
      const claimed = await this.claimAndRun();
      if (!claimed) await sleep(this.options.pollIntervalMs);
    }
  }

  async stop(): Promise<void> {
    this.stopping = true;
    await this.browser?.close().catch(() => undefined);
  }

  private async claimAndRun(): Promise<boolean> {
    // Reclaim runs whose runner died mid-flight. Without this a crashed
    // container would strand its run in `running` forever.
    await maybeOne(this.options.pool, (client) =>
      runReleaseStaleLocks(client, { staleSeconds: 900 }),
    );

    const run = await claimNextRun(this.options.pool, { runnerId: this.options.runnerId });
    if (!run) return false;

    this.options.log(`run ${run.id}: starting against ${run.targetUrl}`);
    const totals = { passed: 0, failed: 0, errored: 0, newBaselines: 0 };

    try {
      const [website] = await websiteFindById(this.options.pool, { id: run.websiteId });
      if (!website) throw new Error(`Run references a website that no longer exists`);

      const settings = WebsiteSettings.parse(website.settings ?? DEFAULT_WEBSITE_SETTINGS);
      const flows = await flowListRunnable(this.options.pool, { websiteId: run.websiteId });

      // Deprecated and disabled flows never reach here — flowListRunnable
      // selects only `active` — so a retired flow contributes nothing to the
      // run's totals and cannot alert.
      this.options.log(`run ${run.id}: ${flows.length} active flow(s)`);

      await inBatches(flows, this.options.concurrency, async (flow) => {
        const status = await this.runOneFlow(run.id, run.targetUrl, flow.id, settings);
        if (status === 'passed') totals.passed += 1;
        else if (status === 'failed') totals.failed += 1;
        else if (status === 'new_baseline') totals.newBaselines += 1;
        else totals.errored += 1;
      });

      await maybeOne(this.options.pool, (client) =>
        runFinish(
          client,
          { status: 'completed', error: null, ...totals },
          { id: run.id },
        ),
      );
      this.options.log(
        `run ${run.id}: done — ${totals.passed} passed, ${totals.failed} failed, ` +
          `${totals.errored} errored, ${totals.newBaselines} new baseline(s)`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.options.log(`run ${run.id}: FAILED — ${message}`);
      await maybeOne(this.options.pool, (client) =>
        runFinish(client, { status: 'failed', error: message, ...totals }, { id: run.id }),
      );
    }

    return true;
  }

  private async runOneFlow(
    runId: string,
    targetUrl: string,
    flowId: string,
    settings: WebsiteSettings,
  ): Promise<ResultStatus> {
    try {
      const input = await this.loadFlow(flowId);

      const outcome = await withTimeout(
        replayFlow(this.browser!, input, settings, targetUrl),
        this.options.flowTimeoutMs,
        `Flow exceeded the ${this.options.flowTimeoutMs}ms limit`,
      );

      const result = await maybeOne(this.options.pool, (client) =>
        resultInsert(client, {
          runId,
          flowId,
          status: outcome.status,
          stepCount: outcome.stepOutcomes.length,
          failedSteps: outcome.failedSteps,
          maxDiffRatio: outcome.maxDiffRatio,
          durationMs: outcome.durationMs,
          error: outcome.error,
          // Stringified deliberately. node-postgres serialises a plain object
          // to JSON for a jsonb column, but treats a JS *array* as a Postgres
          // array literal — so passing these raw sends `{}` and Postgres
          // rejects it as invalid JSON.
          stepOutcomes: JSON.stringify(outcome.stepOutcomes),
          networkMisses: JSON.stringify(outcome.networkMisses),
        }),
      );
      if (!result) throw new Error('Result insert returned no row');

      await this.persistCaptures(result.id, runId, flowId, input.websiteId, outcome);
      return outcome.status;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await maybeOne(this.options.pool, (client) =>
        resultInsert(client, {
          runId,
          flowId,
          status: 'error',
          stepCount: 0,
          failedSteps: 0,
          maxDiffRatio: null,
          durationMs: null,
          error: message,
          stepOutcomes: '[]',
          networkMisses: '[]',
        }),
      );
      return 'error';
    }
  }

  private async persistCaptures(
    resultId: string,
    runId: string,
    flowId: string,
    websiteId: string,
    outcome: Awaited<ReturnType<typeof replayFlow>>,
  ): Promise<void> {
    for (const capture of outcome.captures) {
      const relative = screenshotPath({
        websiteId,
        runId,
        flowId,
        stepIndex: capture.stepIndex,
        kind: 'actual',
      });
      await writeScreenshot(this.options.screenshotDir, relative, capture.screenshot.buffer);

      const screenshot = await maybeOne(this.options.pool, (client) =>
        screenshotInsert(client, {
          resultId,
          stepIndex: capture.stepIndex,
          kind: 'actual',
          path: relative,
          width: capture.screenshot.width,
          height: capture.screenshot.height,
          sha256: capture.screenshot.sha256,
          diffPixels: capture.diffPixels,
          diffRatio: capture.diffRatio,
        }),
      );

      if (capture.diffImage) {
        const diffRelative = screenshotPath({
          websiteId,
          runId,
          flowId,
          stepIndex: capture.stepIndex,
          kind: 'diff',
        });
        await writeScreenshot(this.options.screenshotDir, diffRelative, capture.diffImage);
        await maybeOne(this.options.pool, (client) =>
          screenshotInsert(client, {
            resultId,
            stepIndex: capture.stepIndex,
            kind: 'diff',
            path: diffRelative,
            width: capture.screenshot.width,
            height: capture.screenshot.height,
            sha256: `diff-${capture.screenshot.sha256}`,
            diffPixels: capture.diffPixels,
            diffRatio: capture.diffRatio,
          }),
        );
      }

      // A flow with no baseline yet gets one from this run, unattributed:
      // nobody approved it, it is simply the first observation. Later changes
      // do require a human, which is what makes approval meaningful.
      if (outcome.status === 'new_baseline' && screenshot) {
        await maybeOne(this.options.pool, (client) =>
          baselineInsert(client, {
            flowId,
            stepIndex: capture.stepIndex,
            screenshotId: screenshot.id,
            runId,
            approvedBy: null,
            note: 'Established automatically on the first run of this flow',
          }),
        );
      }
    }
  }

  /** Assemble everything a replay needs from the database and disk. */
  private async loadFlow(flowId: string): Promise<FlowInput> {
    const flow = await flowFindById(this.options.pool, { id: flowId });
    if (!flow) throw new Error(`No flow with id ${flowId}`);

    const [session] = await sessionFindById(this.options.pool, { id: flow.session_id });
    if (!session) throw new Error(`Flow ${flowId} references a session that no longer exists`);

    const allSteps = await stepListBySession(this.options.pool, { sessionId: flow.session_id });
    const from = flow.step_start ?? 0;
    const to = flow.step_end ?? Number.MAX_SAFE_INTEGER;

    const steps = allSteps
      .filter((row) => row.seq >= from && row.seq < to)
      .map((row) =>
        SessionStep.parse({
          seq: row.seq,
          tsOffsetMs: row.ts_offset_ms,
          type: row.type,
          target: row.target ?? undefined,
          value: row.value ?? undefined,
          meta: row.meta ?? {},
        }),
      );

    const network = await networkListBySession(this.options.pool, { sessionId: flow.session_id });

    const baselineRows = await baselineCurrentForFlow(this.options.pool, { flowId });
    const baselines = new Map<number, Buffer>();
    for (const row of baselineRows) {
      const image = await readScreenshot(this.options.screenshotDir, row.path);
      if (image) baselines.set(row.step_index, image);
    }

    return {
      flowId,
      flowName: flow.name,
      websiteId: flow.website_id,
      steps,
      network: network.map(toStoredResponse),
      initialState: InitialState.parse(session.initial_state ?? {}),
      environment: RecordingEnvironment.parse(session.environment),
      recordedAt: session.started_at.getTime(),
      maskSelectors: flow.mask_selectors ?? [],
      baselines,
    };
  }
}

function toStoredResponse(row: {
  method: string;
  url: string;
  normalized_url: string;
  path_key: string;
  ordinal: number;
  status: number;
  response_headers: unknown;
  response_body: unknown;
  failed: boolean;
}): StoredResponse {
  return {
    method: row.method,
    url: row.url,
    normalizedUrl: row.normalized_url,
    pathKey: row.path_key,
    ordinal: row.ordinal,
    status: row.status,
    responseHeaders: (row.response_headers as Record<string, string>) ?? {},
    // pg returns bytea as a Buffer even though TypeSQL types it ArrayBuffer.
    responseBody: (row.response_body as Buffer | null) ?? null,
    failed: row.failed,
  };
}

/**
 * Run tasks with a bounded number in flight.
 *
 * Each replay holds a browser context and roughly a core, so unbounded
 * parallelism would thrash rather than finish sooner.
 */
async function inBatches<T>(
  items: readonly T[],
  concurrency: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    for (;;) {
      const item = queue.shift();
      if (item === undefined) return;
      await task(item);
    }
  });
  await Promise.all(workers);
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
