import { finder } from '@medv/finder';

/**
 * Describing an element well enough to find it again in a different build.
 *
 * This is the crux of the whole system. rrweb records DOM nodes by internal
 * numeric id, which says nothing about how to locate that node in a freshly
 * compiled application — so we capture a deliberately redundant set of handles
 * and let the runner try them in order of durability.
 *
 * The ordering assumption is that a human-meaningful handle (a test id, an
 * accessible name) survives refactors that a structural one (an nth-child
 * chain) does not.
 */

export interface TargetDescriptor {
  testId?: string;
  id?: string;
  role?: string;
  accessibleName?: string;
  tagName: string;
  text?: string;
  placeholder?: string;
  name?: string;
  ariaLabel?: string;
  cssPath?: string;
  nthPath: string;
  frameUrl?: string;
  boundingBox?: { x: number; y: number; width: number; height: number };
  scrollX: number;
  scrollY: number;
}

const TEST_ID_ATTRIBUTES = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa'];

/**
 * Ids that look machine-generated and will differ on the next build.
 *
 * React's `useId` produces `:r1:`, CSS-in-JS libraries produce `css-1a2b3c`,
 * and bundlers append content hashes. Recording these as a locator would
 * produce a flow that fails on the very next deploy for no real reason.
 */
const GENERATED_ID_PATTERNS = [
  /^:r[0-9a-z]+:$/i, // React useId
  /^(css|sc|emotion)-[0-9a-z]{4,}$/i, // CSS-in-JS
  /[0-9a-f]{8,}/i, // embedded content hash
  /^[0-9]+$/, // bare counter
  /^(radix|headlessui|mui|mantine)-/i, // component-library runtime ids
];

/** Tag names whose ARIA role is unambiguous enough to use as a locator. */
const IMPLICIT_ROLES: Record<string, string> = {
  a: 'link',
  button: 'button',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  img: 'img',
  nav: 'navigation',
  main: 'main',
  select: 'combobox',
  textarea: 'textbox',
  form: 'form',
  table: 'table',
  ul: 'list',
  ol: 'list',
  li: 'listitem',
};

const INPUT_TYPE_ROLES: Record<string, string> = {
  button: 'button',
  submit: 'button',
  reset: 'button',
  checkbox: 'checkbox',
  radio: 'radio',
  range: 'slider',
  search: 'searchbox',
  text: 'textbox',
  email: 'textbox',
  tel: 'textbox',
  url: 'textbox',
  number: 'spinbutton',
};

export function isStableId(id: string | null | undefined): id is string {
  if (!id || id.length > 100) return false;
  return !GENERATED_ID_PATTERNS.some((pattern) => pattern.test(id));
}

function firstTestId(element: Element): string | undefined {
  for (const attribute of TEST_ID_ATTRIBUTES) {
    const value = element.getAttribute(attribute);
    if (value) return value;
  }
  return undefined;
}

function implicitRole(element: Element): string | undefined {
  const explicit = element.getAttribute('role');
  if (explicit) return explicit;

  const tag = element.tagName.toLowerCase();
  if (tag === 'input') {
    const type = (element as HTMLInputElement).type?.toLowerCase() ?? 'text';
    return INPUT_TYPE_ROLES[type];
  }
  return IMPLICIT_ROLES[tag];
}

/**
 * The element's accessible name, computed the way a screen reader would.
 *
 * Worth the effort because this is both the most stable locator and the one
 * Playwright resolves natively via `getByRole`. Not a complete implementation
 * of the accname spec — it covers the cases that occur in practice and stops.
 */
function accessibleName(element: Element): string | undefined {
  const ariaLabel = element.getAttribute('aria-label')?.trim();
  if (ariaLabel) return ariaLabel;

  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => element.ownerDocument.getElementById(id)?.textContent?.trim() ?? '')
      .filter(Boolean)
      .join(' ');
    if (text) return truncate(text, 255);
  }

  // A form control's <label>, whether wrapping or referencing.
  if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    const labels = element.labels;
    if (labels && labels.length > 0) {
      const text = Array.from(labels)
        .map((label) => label.textContent?.trim() ?? '')
        .filter(Boolean)
        .join(' ');
      if (text) return truncate(text, 255);
    }
  }

  const alt = element.getAttribute('alt')?.trim();
  if (alt) return truncate(alt, 255);

  const title = element.getAttribute('title')?.trim();
  if (title) return truncate(title, 255);

  // Buttons and links are named by their own text.
  const tag = element.tagName.toLowerCase();
  if (tag === 'button' || tag === 'a' || element.getAttribute('role') === 'button') {
    const text = visibleText(element);
    if (text) return text;
  }

  return undefined;
}

/** Trimmed, whitespace-collapsed text content, capped. */
function visibleText(element: Element): string | undefined {
  const text = element.textContent?.replace(/\s+/g, ' ').trim();
  return text ? truncate(text, 255) : undefined;
}

function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

/**
 * A full `:nth-child` chain from the document root.
 *
 * Always computable and always brittle — the last resort before falling back to
 * raw coordinates. The runner records which strategy actually won, so a flow
 * that only ever resolves this way can be flagged in the dashboard as worth
 * adding a test id to.
 */
export function nthChildPath(element: Element): string {
  const segments: string[] = [];
  let current: Element | null = element;

  while (current && current.nodeType === Node.ELEMENT_NODE && current !== current.ownerDocument.documentElement) {
    const parent: Element | null = current.parentElement;
    if (!parent) break;

    const index = Array.prototype.indexOf.call(parent.children, current) + 1;
    segments.unshift(`${current.tagName.toLowerCase()}:nth-child(${index})`);
    current = parent;

    // Bound the depth: deeply nested component trees can produce enormous
    // selectors, and beyond a point they identify nothing useful anyway.
    if (segments.length >= 30) break;
  }

  return segments.join('>');
}

/**
 * An optimal unique CSS selector, via @medv/finder.
 *
 * Configured to prefer test ids and to ignore classes entirely: utility CSS
 * (Tailwind and friends) makes class-based selectors both enormous and
 * unstable, since a styling tweak would silently break the locator.
 */
function cssPath(element: Element): string | undefined {
  try {
    return finder(element, {
      root: element.ownerDocument.body,
      idName: isStableId,
      className: () => false,
      tagName: () => true,
      attr: (name) => TEST_ID_ATTRIBUTES.includes(name),
      timeoutMs: 100,
    });
  } catch {
    // finder throws if it cannot produce a unique selector within its budget.
    // nthPath always exists, so this is a graceful degradation rather than a
    // failure.
    return undefined;
  }
}

export interface DescribeOptions {
  /** Selectors whose content must not be recorded. */
  maskSelectors: string[];
}

/** True when this element is inside a masked subtree. */
export function isMasked(element: Element, maskSelectors: string[]): boolean {
  if (element instanceof HTMLInputElement && element.type === 'password') return true;
  if (element.closest('[data-tr-mask]')) return true;
  if (maskSelectors.length === 0) return false;

  try {
    return maskSelectors.some((selector) => element.closest(selector) !== null);
  } catch {
    // A malformed selector from configuration must not break recording; treat
    // it as masked, because failing towards *not* capturing data is the safe
    // direction.
    return true;
  }
}

export function describeTarget(element: Element, options: DescribeOptions): TargetDescriptor {
  const masked = isMasked(element, options.maskSelectors);
  const tagName = element.tagName.toLowerCase();
  const rect = element.getBoundingClientRect();

  const descriptor: TargetDescriptor = {
    tagName,
    nthPath: nthChildPath(element),
    scrollX: Math.round(window.scrollX),
    scrollY: Math.round(window.scrollY),
    boundingBox: {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    },
  };

  const testId = firstTestId(element);
  if (testId) descriptor.testId = testId;

  const id = element.getAttribute('id');
  if (isStableId(id)) descriptor.id = id;

  const role = implicitRole(element);
  if (role) descriptor.role = role;

  const name = element.getAttribute('name');
  if (name) descriptor.name = truncate(name, 255);

  const placeholder = element.getAttribute('placeholder');
  if (placeholder && !masked) descriptor.placeholder = truncate(placeholder, 255);

  const ariaLabel = element.getAttribute('aria-label')?.trim();
  if (ariaLabel && !masked) descriptor.ariaLabel = truncate(ariaLabel, 255);

  // Text and accessible names can carry personal data (a user's own name in a
  // greeting, an account number in a heading), so masked subtrees contribute
  // structure only.
  if (!masked) {
    const computed = accessibleName(element);
    if (computed) descriptor.accessibleName = computed;

    const text = visibleText(element);
    if (text) descriptor.text = text;
  }

  const selector = cssPath(element);
  if (selector) descriptor.cssPath = selector;

  if (element.ownerDocument !== document) {
    descriptor.frameUrl = element.ownerDocument.location?.href;
  }

  return descriptor;
}
