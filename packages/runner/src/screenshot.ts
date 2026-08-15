import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import type { Page } from 'playwright';

/**
 * Capturing and comparing what the page looked like.
 *
 * Screenshots are taken at replay time, never at record time. That is the whole
 * trick: both the baseline and the current image come from the same browser,
 * the same viewport and the same container, so a difference between them can
 * only be a difference in the application.
 */

export interface SettleOptions {
  /** Extra wait for motion we cannot detect, from the website's settings. */
  settleDelayMs: number;
  /** Selectors painted over before the shutter opens. */
  maskSelectors: string[];
}

/**
 * Wait until the page has stopped changing.
 *
 * Three conditions, because each catches something the others miss: network
 * idle catches data still loading, two consecutive animation frames catch
 * rendering still settling, and `document.fonts.ready` catches the reflow that
 * happens when a webfont finally swaps in — which otherwise produces a diff on
 * every line of text in the screenshot.
 */
export async function settle(page: Page, options: SettleOptions): Promise<void> {
  await page
    .waitForLoadState('networkidle', { timeout: 5_000 })
    .catch(() => undefined); // A page that polls forever never goes idle; carry on.

  await page
    .evaluate(
      () =>
        new Promise<void>((resolve) => {
          const done = (): void => resolve();
          Promise.race([
            document.fonts?.ready ?? Promise.resolve(),
            new Promise((r) => setTimeout(r, 2000)),
          ]).then(() => {
            requestAnimationFrame(() => requestAnimationFrame(done));
          }, done);
        }),
    )
    .catch(() => undefined);

  if (options.settleDelayMs > 0) {
    await page.waitForTimeout(options.settleDelayMs);
  }
}

export interface CaptureResult {
  buffer: Buffer;
  sha256: string;
  width: number;
  height: number;
}

/**
 * Photograph the page.
 *
 * Volatile regions are masked *before* the shutter, not ignored afterwards: a
 * masked area is painted over, so it cannot contribute a diff at all. Ignoring
 * regions post hoc means the pixels still exist and any coordinate drift
 * reintroduces the noise the mask was meant to remove.
 */
export async function capture(page: Page, options: SettleOptions): Promise<CaptureResult> {
  const masks = options.maskSelectors.map((selector) => page.locator(selector));

  const buffer = await page.screenshot({
    fullPage: false,
    animations: 'disabled',
    caret: 'hide',
    mask: masks,
    maskColor: '#ff00ff',
    scale: 'css',
  });

  const png = PNG.sync.read(buffer);
  return {
    buffer,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    width: png.width,
    height: png.height,
  };
}

export interface DiffOutcome {
  /** Fraction of pixels that differ, 0..1. */
  diffRatio: number;
  diffPixels: number;
  /** A visual diff image, absent when the images match exactly. */
  diffImage: Buffer | null;
  /** Set when the two images are not the same size and cannot be compared. */
  sizeMismatch: { baseline: string; actual: string } | null;
}

/**
 * Compare two screenshots.
 *
 * `pixelThreshold` is per-pixel colour tolerance and absorbs antialiasing;
 * whether the *result* counts as a failure is a separate decision made against
 * the website's `diffThreshold`, so a handful of stray pixels does not fail a
 * flow while a moved button does.
 */
export function diff(
  baseline: Buffer,
  actual: Buffer,
  pixelThreshold: number,
): DiffOutcome {
  const before = PNG.sync.read(baseline);
  const after = PNG.sync.read(actual);

  if (before.width !== after.width || before.height !== after.height) {
    // Comparing different-sized images is meaningless, and pixelmatch throws.
    // A size change is nearly always a real layout change, so report it as a
    // total difference with the sizes named rather than a confusing crash.
    return {
      diffRatio: 1,
      diffPixels: after.width * after.height,
      diffImage: null,
      sizeMismatch: {
        baseline: `${before.width}×${before.height}`,
        actual: `${after.width}×${after.height}`,
      },
    };
  }

  const output = new PNG({ width: before.width, height: before.height });
  const diffPixels = pixelmatch(before.data, after.data, output.data, before.width, before.height, {
    threshold: pixelThreshold,
    // Antialiasing differences are a rendering artefact, not a change to the
    // application, and counting them would make every text-heavy page flaky.
    includeAA: false,
    alpha: 0.2,
  });

  const total = before.width * before.height;
  return {
    diffRatio: total === 0 ? 0 : diffPixels / total,
    diffPixels,
    diffImage: diffPixels > 0 ? PNG.sync.write(output) : null,
    sizeMismatch: null,
  };
}

/**
 * Where a screenshot lives on disk.
 *
 * Grouped by run so retention pruning can delete a whole run's directory, and
 * named by step so a human browsing the volume can find what they are after.
 */
export function screenshotPath(parts: {
  websiteId: string;
  runId: string;
  flowId: string;
  stepIndex: number;
  kind: 'actual' | 'diff';
}): string {
  const step = String(parts.stepIndex).padStart(4, '0');
  return join(parts.websiteId, parts.runId, parts.flowId, `${step}-${parts.kind}.png`);
}

export async function writeScreenshot(
  root: string,
  relativePath: string,
  buffer: Buffer,
): Promise<void> {
  const absolute = join(root, relativePath);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, buffer);
}

export async function readScreenshot(root: string, relativePath: string): Promise<Buffer | null> {
  try {
    return await readFile(join(root, relativePath));
  } catch {
    // A baseline whose file has been pruned or moved is treated as absent, so
    // the step is reported as needing a new baseline rather than crashing the
    // run.
    return null;
  }
}
