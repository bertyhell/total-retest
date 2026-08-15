import type { Frame, Locator, Page } from 'playwright';
import type { TargetDescriptor, TargetStrategy } from '@total-retest/shared';

/**
 * Finding, in a new build, the element a step originally acted on.
 *
 * The recorder captured a deliberately redundant set of handles; this walks
 * them from most to least durable and uses the first that identifies exactly
 * one visible element.
 *
 * "Exactly one" is the important part. A locator matching three buttons is not
 * a success with two extra results — it is an ambiguous instruction, and
 * clicking the first would silently test something other than what was
 * recorded. We move on to the next strategy instead.
 *
 * Which strategy won is recorded per step, so the dashboard can point out a
 * flow surviving only on nth-child paths: it will pass today and break on the
 * next markup change, and a test id would fix it permanently.
 */

export interface ResolutionResult {
  locator: Locator;
  strategy: TargetStrategy;
  /** True when only the structural fallbacks worked. */
  brittle: boolean;
}

/** Strategies that indicate the element was found by shape, not by meaning. */
const BRITTLE_STRATEGIES = new Set<TargetStrategy>(['nthPath', 'coordinates']);

/** How long to wait for a candidate before trying the next strategy. */
const CANDIDATE_TIMEOUT_MS = 2_000;

export async function resolveTarget(
  page: Page,
  descriptor: TargetDescriptor,
): Promise<ResolutionResult | null> {
  // An element recorded inside an iframe has to be looked for in that frame;
  // searching the main document would never find it.
  const scope: Page | Frame = descriptor.frameUrl
    ? (page.frames().find((frame) => frame.url() === descriptor.frameUrl) ?? page)
    : page;

  for (const attempt of candidates(scope, descriptor)) {
    const found = await firstUnique(attempt.locator);
    if (found) {
      return {
        locator: found,
        strategy: attempt.strategy,
        brittle: BRITTLE_STRATEGIES.has(attempt.strategy),
      };
    }
  }

  return null;
}

function* candidates(
  scope: Page | Frame,
  descriptor: TargetDescriptor,
): Generator<{ strategy: TargetStrategy; locator: Locator }> {
  // A test id exists to be a stable hook, so it is trusted above everything.
  if (descriptor.testId) {
    yield { strategy: 'testId', locator: scope.locator(`[data-testid=${quote(descriptor.testId)}]`) };
  }

  if (descriptor.id) {
    yield { strategy: 'id', locator: scope.locator(`#${cssEscape(descriptor.id)}`) };
  }

  // Role plus accessible name is what a person (or a screen reader) uses to
  // identify a control, which is exactly why it survives refactors that break
  // structural selectors.
  if (descriptor.role && descriptor.accessibleName) {
    yield {
      strategy: 'roleAndName',
      locator: scope.getByRole(descriptor.role as Parameters<Page['getByRole']>[0], {
        name: descriptor.accessibleName,
        exact: true,
      }),
    };
  }

  if (descriptor.placeholder) {
    yield { strategy: 'placeholderOrName', locator: scope.getByPlaceholder(descriptor.placeholder, { exact: true }) };
  }

  if (descriptor.name) {
    yield {
      strategy: 'placeholderOrName',
      locator: scope.locator(`${descriptor.tagName}[name=${quote(descriptor.name)}]`),
    };
  }

  if (descriptor.cssPath) {
    yield { strategy: 'cssPath', locator: scope.locator(descriptor.cssPath) };
  }

  if (descriptor.text) {
    yield {
      strategy: 'text',
      locator: scope.getByText(descriptor.text, { exact: true }),
    };
  }

  if (descriptor.nthPath) {
    yield { strategy: 'nthPath', locator: scope.locator(descriptor.nthPath) };
  }
}

/**
 * Return the locator only if it identifies exactly one visible element.
 *
 * Invisible matches are excluded before counting: a page commonly holds a
 * mobile and a desktop copy of the same navigation, only one of which is
 * displayed, and counting both would reject a locator that is in fact
 * unambiguous.
 */
async function firstUnique(locator: Locator): Promise<Locator | null> {
  try {
    const visible = locator.locator('visible=true');
    await visible.first().waitFor({ state: 'attached', timeout: CANDIDATE_TIMEOUT_MS });
    const count = await visible.count();
    return count === 1 ? visible.first() : null;
  } catch {
    // Nothing matched within the budget. Not an error — just this strategy's
    // turn ending.
    return null;
  }
}

/**
 * Last resort: click wherever the element used to be.
 *
 * Only reached when every locator failed, which usually means the element is
 * genuinely gone. Kept because a page can be built entirely from canvas or
 * from components with no accessible markup at all, where coordinates are the
 * only handle that ever existed.
 */
export async function clickByCoordinates(
  page: Page,
  descriptor: TargetDescriptor,
  offsetX = 0,
  offsetY = 0,
): Promise<boolean> {
  const box = descriptor.boundingBox;
  if (!box) return false;

  // Coordinates were captured relative to the viewport at a particular scroll
  // position, so that scroll has to be restored for them to mean anything.
  await page.evaluate(
    ([x, y]) => window.scrollTo(x as number, y as number),
    [descriptor.scrollX, descriptor.scrollY],
  );

  await page.mouse.click(
    box.x + (offsetX || box.width / 2),
    box.y + (offsetY || box.height / 2),
  );
  return true;
}

/** Quote a value for a CSS attribute selector. */
function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Escape an id for use in a `#id` selector.
 *
 * Ids legally contain characters that are CSS syntax — colons in Rails and
 * Angular output, dots in generated names — and an unescaped one silently
 * becomes a different selector rather than failing loudly.
 */
function cssEscape(value: string): string {
  return value.replace(/([ !"#$%&'()*+,.\/:;<=>?@[\\\]^`{|}~])/g, '\\$1');
}
