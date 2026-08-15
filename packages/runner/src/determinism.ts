/**
 * Making a replayed page behave the same way twice.
 *
 * A truly deterministic scheduler would need a custom Chromium build with a
 * patched event loop. We cannot ship a patched browser, so we do the next best
 * thing: neutralise the sources of variation that actually cause screenshot
 * diffs, from inside the page, before any application code runs.
 *
 * That covers the overwhelming majority of real flakiness — clocks, randomness,
 * animation timing, font loading — and leaves only genuine scheduler races,
 * which are rare and usually indicate a real bug worth seeing.
 *
 * Everything here is injected with `addInitScript`, which Playwright evaluates
 * on every document *before* the page's own scripts. Patching afterwards would
 * be too late: an app that captured `Date.now` at module scope would already
 * hold the real one.
 */

export interface DeterminismOptions {
  /** Wall-clock origin, taken from when the session was recorded. */
  clockStartMs: number;
  /** Seed for the PRNG. Derived from the flow id so a flow is reproducible. */
  seed: number;
}

/**
 * The script injected into every document.
 *
 * Written as a single stringified function because it is serialised to the
 * browser: it cannot close over anything from this module, so all state comes
 * in through the options argument.
 */
export function determinismScript(options: DeterminismOptions): string {
  return `(${installDeterminism.toString()})(${JSON.stringify(options)})`;
}

function installDeterminism(options: { clockStartMs: number; seed: number }): void {
  // ── Randomness ──────────────────────────────────────────────────────────
  // mulberry32: tiny, fast, and good enough that an app cannot tell the
  // difference — which is the only property that matters here.
  let state = options.seed >>> 0;
  const random = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Math.random = random;

  const cryptoRef = globalThis.crypto as Crypto | undefined;
  if (cryptoRef) {
    // Seeded too, because ids leaking into the DOM (React keys, generated
    // element ids rendered as text) would otherwise differ on every run and
    // show up as a diff.
    try {
      Object.defineProperty(cryptoRef, 'getRandomValues', {
        configurable: true,
        value: <T extends ArrayBufferView | null>(array: T): T => {
          if (array && ArrayBuffer.isView(array)) {
            const bytes = new Uint8Array(
              array.buffer,
              array.byteOffset,
              array.byteLength,
            );
            for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(random() * 256);
          }
          return array;
        },
      });
      Object.defineProperty(cryptoRef, 'randomUUID', {
        configurable: true,
        value: () =>
          'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
            const value = Math.floor(random() * 16);
            return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16);
          }),
      });
    } catch {
      // Some environments make these non-configurable. Not fatal.
    }
  }

  // ── Time ────────────────────────────────────────────────────────────────
  // A virtual clock that starts where the recording did and advances slowly on
  // read. Freezing it outright breaks anything that waits for time to pass
  // (polling, debounces, "is it stale?" checks) and would hang a replay;
  // advancing a millisecond per read keeps such code moving while keeping any
  // rendered timestamp stable enough to diff.
  const RealDate = Date;
  let virtualNow = options.clockStartMs;
  const now = (): number => {
    virtualNow += 1;
    return virtualNow;
  };

  class DeterministicDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) {
        super(now());
      } else {
        // @ts-expect-error forwarding a variadic constructor
        super(...args);
      }
    }
    static override now(): number {
      return now();
    }
  }
  // @ts-expect-error replacing a global
  Date = DeterministicDate;

  const timeOrigin = performance.timeOrigin;
  Object.defineProperty(performance, 'now', {
    configurable: true,
    value: () => now() - timeOrigin,
  });

  // ── Motion ──────────────────────────────────────────────────────────────
  // Screenshots are taken between steps, so an in-flight animation is pure
  // noise: the same page photographed twice mid-transition differs by however
  // many milliseconds apart the two runs were. Killing motion entirely is what
  // makes a diff mean "something changed" rather than "we looked at a
  // different frame".
  const style = document.createElement('style');
  style.setAttribute('data-total-retest', 'determinism');
  style.textContent = [
    '*, *::before, *::after {',
    '  animation-duration: 0s !important;',
    '  animation-delay: 0s !important;',
    '  animation-iteration-count: 1 !important;',
    '  transition-duration: 0s !important;',
    '  transition-delay: 0s !important;',
    '  scroll-behavior: auto !important;',
    '}',
    // A blinking text cursor is a 50/50 coin flip in any screenshot of a
    // focused input.
    '* { caret-color: transparent !important; }',
    // Scrollbar rendering differs between the recording machine and the
    // container; overlay them so they never contribute a diff.
    '::-webkit-scrollbar { display: none !important; }',
  ].join('\\n');

  const attach = (): void => {
    (document.head ?? document.documentElement).appendChild(style);
  };
  if (document.head) attach();
  else document.addEventListener('DOMContentLoaded', attach, { once: true });

  // Tell the application it is under test, so app code can branch on it via
  // window.TotalRetest.isRunningAsTest.
  (window as unknown as Record<string, unknown>).__TOTAL_RETEST_IS_TEST__ = true;
}

/**
 * Derive a stable 32-bit seed from a flow id.
 *
 * The same flow always gets the same seed, so two runs of it see the same
 * "random" values; different flows get different ones, so a bug that only
 * appears for particular values is still reachable somewhere in the suite.
 */
export function seedFromId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
