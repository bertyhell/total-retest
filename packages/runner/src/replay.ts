import type { Browser, BrowserContext, Page } from 'playwright';
import {
  SessionStep,
  StepMeta,
  TargetDescriptor,
  SCREENSHOT_AFTER,
  type NetworkMiss,
  type ResultStatus,
  type StepOutcome,
  type WebsiteSettings,
} from '@total-retest/shared';
import { determinismScript, seedFromId } from './determinism.js';
import { NetworkStubber, type StoredResponse } from './network-stub.js';
import { clickByCoordinates, resolveTarget } from './resolve-target.js';
import { capture, diff, settle, type CaptureResult } from './screenshot.js';

/**
 * What replay types into a field whose real value was never recorded.
 *
 * Masked inputs (passwords above all) are deliberately not captured. This does
 * not break the flow, because the response to whatever the application does
 * with the value is itself replayed from the recording — a login "succeeds"
 * during replay because its stubbed response says so, not because the password
 * was right. The placeholder only has to survive client-side validation, which
 * is why it looks like this rather than being blank.
 */
const MASKED_PLACEHOLDER = 'TotalRetest1!';

export interface FlowInput {
  flowId: string;
  flowName: string;
  websiteId: string;
  steps: SessionStep[];
  network: StoredResponse[];
  initialState: {
    localStorage: Record<string, string>;
    sessionStorage: Record<string, string>;
    cookies: { name: string; value: string; domain?: string; path?: string }[];
  };
  environment: {
    url: string;
    userAgent: string;
    viewportWidth: number;
    viewportHeight: number;
    locale: string;
    timezone: string;
  };
  recordedAt: number;
  maskSelectors: string[];
  /** Approved baseline images keyed by step index. */
  baselines: Map<number, Buffer>;
}

export interface StepCapture {
  stepIndex: number;
  screenshot: CaptureResult;
  diffImage: Buffer | null;
  diffRatio: number | null;
  diffPixels: number | null;
}

export interface ReplayOutcome {
  status: ResultStatus;
  stepOutcomes: StepOutcome[];
  captures: StepCapture[];
  networkMisses: NetworkMiss[];
  maxDiffRatio: number | null;
  failedSteps: number;
  durationMs: number;
  error: string | null;
}

export async function replayFlow(
  browser: Browser,
  input: FlowInput,
  settings: WebsiteSettings,
  targetUrl: string,
): Promise<ReplayOutcome> {
  const startedAt = Date.now();
  const stepOutcomes: StepOutcome[] = [];
  const captures: StepCapture[] = [];

  const targetOrigin = new URL(targetUrl).origin;
  const stubber = new NetworkStubber({
    records: input.network,
    onMiss: settings.onNetworkMiss,
    volatileQueryParams: settings.volatileQueryParams,
    patterns: settings.networkPatterns,
    targetOrigin,
  });

  let context: BrowserContext | null = null;
  let fatalError: string | null = null;

  try {
    context = await browser.newContext({
      viewport: { width: settings.viewportWidth, height: settings.viewportHeight },
      userAgent: input.environment.userAgent,
      locale: input.environment.locale,
      timezoneId: input.environment.timezone,
      deviceScaleFactor: 1,
      // Tells the application's backend it is serving a replay, so it can
      // branch on that if it needs to.
      extraHTTPHeaders: { 'x-total-retest-is-test': '1' },
    });

    await context.addInitScript(
      determinismScript({
        clockStartMs: input.recordedAt,
        seed: seedFromId(input.flowId),
      }),
    );
    await context.addInitScript(storageScript(input.initialState));

    if (input.initialState.cookies.length > 0) {
      await context.addCookies(
        input.initialState.cookies.map((cookie) => ({
          name: cookie.name,
          value: cookie.value,
          domain: new URL(targetUrl).hostname,
          path: cookie.path ?? '/',
        })),
      );
    }

    await stubber.install(context);

    const page = await context.newPage();
    const maskSelectors = [...settings.maskSelectors, ...input.maskSelectors];
    const settleOptions = { settleDelayMs: settings.settleDelayMs, maskSelectors };

    // Land on the recorded entry point, rewritten onto the deployment under
    // test: the session was recorded against one origin and may be replayed
    // against any other.
    await page.goto(rewriteOrigin(input.environment.url, targetUrl), {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });

    let screenshotIndex = 0;

    for (const [index, step] of input.steps.entries()) {
      const stepStartedAt = Date.now();
      let resolvedBy: string | null = null;
      let brittle = false;
      let stepError: string | null = null;

      try {
        const resolution = await dispatch(page, step, targetUrl);
        resolvedBy = resolution.strategy;
        brittle = resolution.brittle;
      } catch (error) {
        stepError = error instanceof Error ? error.message : String(error);
      }

      let diffRatio: number | null = null;
      let failed = false;

      if (!stepError && SCREENSHOT_AFTER.includes(step.type)) {
        await settle(page, settleOptions);
        const shot = await capture(page, settleOptions);
        const baseline = input.baselines.get(screenshotIndex);

        if (baseline) {
          const comparison = diff(baseline, shot.buffer, settings.pixelThreshold);
          diffRatio = comparison.diffRatio;
          failed = comparison.diffRatio > settings.diffThreshold;
          if (comparison.sizeMismatch) {
            stepError = `Screenshot size changed from ${comparison.sizeMismatch.baseline} to ${comparison.sizeMismatch.actual}`;
          }
          captures.push({
            stepIndex: screenshotIndex,
            screenshot: shot,
            diffImage: comparison.diffImage,
            diffRatio: comparison.diffRatio,
            diffPixels: comparison.diffPixels,
          });
        } else {
          // No baseline for this step: this run establishes one.
          captures.push({
            stepIndex: screenshotIndex,
            screenshot: shot,
            diffImage: null,
            diffRatio: null,
            diffPixels: null,
          });
        }
        screenshotIndex += 1;
      }

      stepOutcomes.push({
        stepIndex: index,
        seq: step.seq,
        type: step.type,
        resolvedBy,
        brittle,
        durationMs: Date.now() - stepStartedAt,
        error: stepError,
        diffRatio,
        failed,
      });

      // A step that could not run invalidates everything after it: the page is
      // no longer in the state the remaining steps assume, so continuing would
      // produce a cascade of failures that all trace back to this one.
      if (stepError) {
        fatalError = `Step ${index} (${step.type}): ${stepError}`;
        break;
      }
    }
  } catch (error) {
    fatalError = error instanceof Error ? error.message : String(error);
  } finally {
    await context?.close().catch(() => undefined);
  }

  const failedSteps = stepOutcomes.filter((outcome) => outcome.failed).length;
  const ratios = stepOutcomes
    .map((outcome) => outcome.diffRatio)
    .filter((ratio): ratio is number => ratio !== null);
  const hadBaselines = input.baselines.size > 0;

  return {
    status: resolveStatus({ fatalError, failedSteps, hadBaselines }),
    stepOutcomes,
    captures,
    networkMisses: stubber.getMisses(),
    maxDiffRatio: ratios.length > 0 ? Math.max(...ratios) : null,
    failedSteps,
    durationMs: Date.now() - startedAt,
    error: fatalError,
  };
}

function resolveStatus(input: {
  fatalError: string | null;
  failedSteps: number;
  hadBaselines: boolean;
}): ResultStatus {
  if (input.fatalError) return 'error';
  if (input.failedSteps > 0) return 'failed';
  // A flow with nothing to compare against has not passed — it has produced
  // the thing future runs will be compared to, which is a different claim and
  // deserves its own status.
  if (!input.hadBaselines) return 'new_baseline';
  return 'passed';
}

/** Perform one recorded step against the live page. */
async function dispatch(
  page: Page,
  step: SessionStep,
  targetUrl: string,
): Promise<{ strategy: string | null; brittle: boolean }> {
  const meta = StepMeta.parse(step.meta ?? {});

  switch (step.type) {
    case 'navigate': {
      const destination = rewriteOrigin(step.value ?? '', targetUrl);
      // Client-side route changes are driven by the clicks that caused them;
      // re-navigating would throw away the application state those clicks
      // built. Only a real page load is reproduced as a navigation.
      if (meta.navigationKind === 'load' && destination !== page.url()) {
        await page.goto(destination, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      }
      return { strategy: null, brittle: false };
    }

    case 'resize':
      await page.setViewportSize({
        width: meta.width ?? page.viewportSize()?.width ?? 1280,
        height: meta.height ?? page.viewportSize()?.height ?? 800,
      });
      return { strategy: null, brittle: false };

    case 'scroll': {
      if (!step.target) {
        await page.evaluate(
          ([x, y]) => window.scrollTo(x as number, y as number),
          [meta.scrollX ?? 0, meta.scrollY ?? 0],
        );
        return { strategy: null, brittle: false };
      }
      const resolved = await require_(page, step.target, step);
      await resolved.locator.evaluate(
        (element, [x, y]) => {
          element.scrollLeft = x as number;
          element.scrollTop = y as number;
        },
        [meta.scrollX ?? 0, meta.scrollY ?? 0],
      );
      return { strategy: resolved.strategy, brittle: resolved.brittle };
    }

    case 'custom':
      // Custom events are markers for humans reading the timeline; there is
      // nothing to perform.
      return { strategy: null, brittle: false };

    case 'key': {
      if (!step.target) {
        await page.keyboard.press(step.value ?? 'Enter');
        return { strategy: null, brittle: false };
      }
      const resolved = await require_(page, step.target, step);
      await resolved.locator.press(step.value ?? 'Enter');
      return { strategy: resolved.strategy, brittle: resolved.brittle };
    }

    default: {
      if (!step.target) throw new Error(`Step type "${step.type}" needs a target but has none`);
      const resolved = await require_(page, step.target, step);

      switch (step.type) {
        case 'click':
          await resolved.locator.click({ timeout: 10_000 });
          break;
        case 'dblclick':
          await resolved.locator.dblclick({ timeout: 10_000 });
          break;
        case 'contextmenu':
          await resolved.locator.click({ button: 'right', timeout: 10_000 });
          break;
        case 'input':
          await resolved.locator.fill(meta.masked ? MASKED_PLACEHOLDER : (step.value ?? ''), {
            timeout: 10_000,
          });
          break;
        case 'select':
          await resolved.locator.selectOption(step.value ?? '', { timeout: 10_000 });
          break;
        case 'check':
          await resolved.locator.setChecked(step.value === 'true', { timeout: 10_000 });
          break;
        case 'submit':
          // Submitting through the form element rather than clicking a button
          // reproduces what the recorder saw, which may have been Enter in a
          // field rather than a click at all.
          await resolved.locator.evaluate((element) => {
            const form = element instanceof HTMLFormElement ? element : element.closest('form');
            form?.requestSubmit();
          });
          break;
        default:
          throw new Error(`Unsupported step type "${step.type}"`);
      }

      return { strategy: resolved.strategy, brittle: resolved.brittle };
    }
  }
}

/**
 * Resolve a target or fail the step, falling back to coordinates first.
 *
 * The coordinate fallback exists for pages built from canvas or from
 * components with no accessible markup, where no locator ever existed. It is
 * marked brittle so the dashboard can say so.
 */
async function require_(
  page: Page,
  descriptor: TargetDescriptor,
  step: SessionStep,
): Promise<{ locator: import('playwright').Locator; strategy: string; brittle: boolean }> {
  const resolved = await resolveTarget(page, descriptor);
  if (resolved) {
    return { locator: resolved.locator, strategy: resolved.strategy, brittle: resolved.brittle };
  }

  if (step.type === 'click' && descriptor.boundingBox) {
    const meta = StepMeta.parse(step.meta ?? {});
    const clicked = await clickByCoordinates(page, descriptor, meta.offsetX, meta.offsetY);
    if (clicked) {
      // Signalled by throwing nothing but returning a locator that will not be
      // used — the click has already happened.
      return { locator: page.locator('html'), strategy: 'coordinates', brittle: true };
    }
  }

  throw new Error(
    `Could not find the element for this step. Tried ${describeAttempts(descriptor)}. ` +
      'It has probably been removed or renamed — if that is intentional, approve the new ' +
      'rendering or deprecate the flow.',
  );
}

function describeAttempts(descriptor: TargetDescriptor): string {
  const attempts: string[] = [];
  if (descriptor.testId) attempts.push(`test id "${descriptor.testId}"`);
  if (descriptor.id) attempts.push(`id "${descriptor.id}"`);
  if (descriptor.role && descriptor.accessibleName) {
    attempts.push(`${descriptor.role} named "${descriptor.accessibleName}"`);
  }
  if (descriptor.cssPath) attempts.push(`selector "${descriptor.cssPath}"`);
  if (descriptor.text) attempts.push(`text "${descriptor.text}"`);
  return attempts.length > 0 ? attempts.join(', ') : `a <${descriptor.tagName}>`;
}

/**
 * Point a recorded URL at the deployment under test.
 *
 * A session recorded on localhost has to replay against staging, so the path,
 * query and fragment are kept while the origin is swapped. Relative or
 * unparseable values are returned untouched.
 */
export function rewriteOrigin(recordedUrl: string, targetUrl: string): string {
  try {
    const recorded = new URL(recordedUrl);
    const target = new URL(targetUrl);
    // Preserve any base path the target carries, e.g. https://host/app.
    const basePath = target.pathname.replace(/\/$/, '');
    return `${target.origin}${basePath}${recorded.pathname}${recorded.search}${recorded.hash}`;
  } catch {
    return recordedUrl;
  }
}

/** Restore recorded storage before the application reads it. */
function storageScript(state: FlowInput['initialState']): string {
  return `(${((data: { localStorage: Record<string, string>; sessionStorage: Record<string, string> }) => {
    try {
      for (const [key, value] of Object.entries(data.localStorage)) {
        window.localStorage.setItem(key, value);
      }
      for (const [key, value] of Object.entries(data.sessionStorage)) {
        window.sessionStorage.setItem(key, value);
      }
    } catch {
      // Storage can be unavailable in a partitioned context; the replay still
      // runs, it just starts logged out.
    }
  }).toString()})(${JSON.stringify({
    localStorage: state.localStorage,
    sessionStorage: state.sessionStorage,
  })})`;
}
