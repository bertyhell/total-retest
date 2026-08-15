import { describeTarget, isMasked, type TargetDescriptor } from './target.js';

/**
 * The semantic step stream: the actions the runner will replay.
 *
 * Deliberately coarse. We do not record every keystroke — a debounced `input`
 * step carries the final value — and we do not record mouse movement at all.
 * A replay only needs the actions that change application state, and a smaller
 * stream makes flow signatures stable enough to deduplicate reliably.
 */

export interface SessionStep {
  seq: number;
  tsOffsetMs: number;
  type: string;
  target?: TargetDescriptor;
  value?: string;
  meta: Record<string, unknown>;
}

/** Keys worth their own step. Ordinary typing arrives as an `input` step. */
const RECORDED_KEYS = new Set([
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

const INPUT_DEBOUNCE_MS = 400;

/**
 * How recently a click or Enter must have happened for a `submit` to be
 * treated as its consequence rather than an action of its own.
 *
 * Generous, because the gap includes whatever the page's own submit handler
 * does first — validation, a spinner, an await — before the event reaches us.
 */
const SUBMIT_ATTRIBUTION_WINDOW_MS = 1000;
const SCROLL_THROTTLE_MS = 250;
const RESIZE_THROTTLE_MS = 500;
const MAX_VALUE_LENGTH = 64 * 1024;

export interface StepCollectorOptions {
  maskSelectors: string[];
  onStep: (step: SessionStep) => void;
}

export class StepCollector {
  private seq = 0;
  private readonly startedAt = Date.now();
  private paused = false;
  private disposed = false;
  private readonly cleanups: Array<() => void> = [];
  private readonly pendingInputs = new Map<Element, ReturnType<typeof setTimeout>>();
  private lastScrollAt = 0;
  private lastResizeAt = 0;
  /** When the last click or key step was emitted; see onSubmit. */
  private lastInteractionAt = 0;

  constructor(private readonly options: StepCollectorOptions) {}

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  attach(): void {
    // Capture phase throughout: an application that calls stopPropagation on
    // its own handlers would otherwise make its most interesting interactions
    // invisible to us.
    this.on(document, 'click', (event) => this.onPointer(event as MouseEvent, 'click'));
    this.on(document, 'dblclick', (event) => this.onPointer(event as MouseEvent, 'dblclick'));
    this.on(document, 'contextmenu', (event) => this.onPointer(event as MouseEvent, 'contextmenu'));
    this.on(document, 'input', (event) => this.onInput(event));
    this.on(document, 'change', (event) => this.onChange(event));
    this.on(document, 'keydown', (event) => this.onKeyDown(event as KeyboardEvent));
    this.on(document, 'submit', (event) => this.onSubmit(event));
    this.on(document, 'scroll', (event) => this.onScroll(event), true);
    this.on(window, 'resize', () => this.onResize());

    this.patchHistory();
    this.on(window, 'popstate', () => this.recordNavigation('popstate'));
    this.on(window, 'hashchange', () => this.recordNavigation('hashchange'));

    // The entry point of the session.
    this.recordNavigation('load');
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.pendingInputs.values()) clearTimeout(timer);
    this.pendingInputs.clear();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
  }

  /** Emit a step from `window.TotalRetest.recordCustomEvent`. */
  recordCustom(name: string, payload?: unknown): void {
    this.emit({ type: 'custom', value: name, meta: { custom: payload } });
  }

  // ── Handlers ─────────────────────────────────────────────────────────────

  private onPointer(event: MouseEvent, type: string): void {
    const element = this.elementOf(event);
    if (!element) return;

    // Emit any half-typed value before the click.
    //
    // Typing is debounced, so a user who types and immediately clicks would
    // otherwise produce `click` then `input` — and replaying that order clicks
    // Submit before filling the form. The debounce is about not recording every
    // keystroke, not about deferring the value past the next action.
    this.flushAllPendingInputs();

    this.lastInteractionAt = Date.now();

    const rect = element.getBoundingClientRect();
    this.emit({
      type,
      target: this.describe(element),
      meta: {
        offsetX: Math.round(event.clientX - rect.left),
        offsetY: Math.round(event.clientY - rect.top),
        modifiers: modifiersOf(event),
      },
    });
  }

  private onInput(event: Event): void {
    const element = this.elementOf(event);
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return;
    // Checkboxes and radios are state changes, not typing; `change` handles them.
    if (element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')) {
      return;
    }

    // Debounce so a typed word produces one step carrying its final value,
    // rather than one step per character.
    const existing = this.pendingInputs.get(element);
    if (existing) clearTimeout(existing);

    this.pendingInputs.set(
      element,
      setTimeout(() => {
        this.pendingInputs.delete(element);
        const masked = isMasked(element, this.options.maskSelectors);
        this.emit({
          type: 'input',
          target: this.describe(element),
          // A masked value never leaves the browser. Replay still works,
          // because the response to whatever the app does with it is itself
          // replayed from the recording — a login "succeeds" during replay
          // because its stubbed response says so, not because the password
          // was correct.
          value: masked ? undefined : element.value.slice(0, MAX_VALUE_LENGTH),
          meta: masked ? { masked: true, length: element.value.length } : {},
        });
      }, INPUT_DEBOUNCE_MS),
    );
  }

  private onChange(event: Event): void {
    const element = this.elementOf(event);
    if (!element) return;

    if (element instanceof HTMLSelectElement) {
      this.emit({ type: 'select', target: this.describe(element), value: element.value, meta: {} });
      return;
    }

    if (element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')) {
      this.emit({
        type: 'check',
        target: this.describe(element),
        value: String(element.checked),
        meta: {},
      });
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (!RECORDED_KEYS.has(event.key)) return;
    const element = this.elementOf(event);

    // Flush any pending input first, so "type then press Enter" replays in the
    // order it happened rather than with the text arriving after the submit.
    if (element) this.flushPendingInput(element);

    this.lastInteractionAt = Date.now();
    this.emit({
      type: 'key',
      target: element ? this.describe(element) : undefined,
      value: event.key,
      meta: { modifiers: modifiersOf(event) },
    });
  }

  private onSubmit(event: Event): void {
    const element = this.elementOf(event);
    if (!element) return;

    // A form submitted by clicking its submit button, or by pressing Enter in
    // one of its fields, is a *consequence* of an action already recorded —
    // not a second action. Recording both makes replay perform the journey
    // twice: the click submits and navigates away, then the submit step looks
    // for a form that no longer exists and fails the flow.
    //
    // Only a submit with no preceding interaction is its own step, which means
    // it was triggered programmatically and replay does have to reproduce it.
    if (Date.now() - this.lastInteractionAt < SUBMIT_ATTRIBUTION_WINDOW_MS) return;

    this.flushPendingInput(element);
    this.emit({ type: 'submit', target: this.describe(element), meta: {} });
  }

  private onScroll(event: Event): void {
    const now = Date.now();
    if (now - this.lastScrollAt < SCROLL_THROTTLE_MS) return;
    this.lastScrollAt = now;

    const target = event.target;
    const isDocument = target === document || target === document.documentElement || target === document.body;

    this.emit({
      type: 'scroll',
      target: !isDocument && target instanceof Element ? this.describe(target) : undefined,
      meta: isDocument
        ? { scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) }
        : {
            scrollX: Math.round((target as Element).scrollLeft),
            scrollY: Math.round((target as Element).scrollTop),
          },
    });
  }

  private onResize(): void {
    const now = Date.now();
    if (now - this.lastResizeAt < RESIZE_THROTTLE_MS) return;
    this.lastResizeAt = now;
    this.emit({
      type: 'resize',
      meta: { width: window.innerWidth, height: window.innerHeight },
    });
  }

  /**
   * Observe client-side navigation.
   *
   * Single-page apps change the URL without a page load, and a flow that
   * crosses routes is exactly the kind worth testing — so `pushState` and
   * `replaceState` are wrapped. The originals are restored on dispose so we
   * leave the page as we found it.
   */
  private patchHistory(): void {
    const originalPush = history.pushState;
    const originalReplace = history.replaceState;

    history.pushState = (...args: Parameters<History['pushState']>) => {
      const result = originalPush.apply(history, args);
      this.recordNavigation('pushState');
      return result;
    };
    history.replaceState = (...args: Parameters<History['replaceState']>) => {
      const result = originalReplace.apply(history, args);
      this.recordNavigation('replaceState');
      return result;
    };

    this.cleanups.push(() => {
      history.pushState = originalPush;
      history.replaceState = originalReplace;
    });
  }

  private recordNavigation(kind: string): void {
    this.emit({ type: 'navigate', value: location.href, meta: { navigationKind: kind } });
  }

  // ── Plumbing ─────────────────────────────────────────────────────────────

  /** Flush every debounced input, preserving the order they were typed in. */
  private flushAllPendingInputs(): void {
    for (const element of [...this.pendingInputs.keys()]) {
      this.flushPendingInput(element);
    }
  }

  private flushPendingInput(element: Element): void {
    const timer = this.pendingInputs.get(element);
    if (!timer) return;
    clearTimeout(timer);
    this.pendingInputs.delete(element);

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const masked = isMasked(element, this.options.maskSelectors);
      this.emit({
        type: 'input',
        target: this.describe(element),
        value: masked ? undefined : element.value.slice(0, MAX_VALUE_LENGTH),
        meta: masked ? { masked: true, length: element.value.length } : {},
      });
    }
  }

  private describe(element: Element): TargetDescriptor {
    return describeTarget(element, { maskSelectors: this.options.maskSelectors });
  }

  /**
   * Resolve the deepest element an event actually hit.
   *
   * `composedPath()[0]` rather than `event.target`, so a click on a control
   * inside a shadow root describes that control instead of its host — the host
   * is usually a custom element with no useful locators at all.
   */
  private elementOf(event: Event): Element | null {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const first = path[0] ?? event.target;
    return first instanceof Element ? first : null;
  }

  private emit(partial: Omit<SessionStep, 'seq' | 'tsOffsetMs'>): void {
    if (this.paused || this.disposed) return;
    this.options.onStep({
      seq: this.seq++,
      tsOffsetMs: Date.now() - this.startedAt,
      ...partial,
    });
  }

  private on(
    target: EventTarget,
    type: string,
    handler: (event: Event) => void,
    passive = false,
  ): void {
    // Every handler is wrapped: a bug in the recorder must never surface as an
    // exception inside the host application's event dispatch.
    const safe = (event: Event): void => {
      try {
        handler(event);
      } catch (error) {
        console.warn(`[total-retest] error handling ${type}`, error);
      }
    };
    const options: AddEventListenerOptions = { capture: true, passive };
    target.addEventListener(type, safe, options);
    this.cleanups.push(() => target.removeEventListener(type, safe, options));
  }
}

function modifiersOf(event: MouseEvent | KeyboardEvent): string[] {
  const modifiers: string[] = [];
  if (event.altKey) modifiers.push('Alt');
  if (event.ctrlKey) modifiers.push('Control');
  if (event.metaKey) modifiers.push('Meta');
  if (event.shiftKey) modifiers.push('Shift');
  return modifiers;
}
