import { readConfig } from './config.js';
import { Recorder, type TotalRetestApi } from './recorder.js';

/**
 * Entry point for recorder.js.
 *
 * Install with a synchronous script tag, before any application code:
 *
 *   <script src="https://retest.example.com/recorder.js"
 *           data-project-key="trp_..."></script>
 *
 * No `async`, no `defer`, and as early in <head> as possible. The ordering
 * matters: the network plugin has to patch `fetch` and `XMLHttpRequest` before
 * the application gets a reference to them, or the calls made during startup —
 * usually the most important ones — are never captured.
 */

declare global {
  interface Window {
    TotalRetest?: TotalRetestApi;
  }
}

function bootstrap(): void {
  const config = readConfig();
  if (!config) return;

  // The runner sets this before the page loads, so an application can branch on
  // `window.TotalRetest?.isRunningAsTest` during replay.
  config.isRunningAsTest = Boolean(
    (window as unknown as { __TOTAL_RETEST_IS_TEST__?: boolean }).__TOTAL_RETEST_IS_TEST__,
  );

  const recorder = new Recorder(config);
  window.TotalRetest = recorder;

  // Never record a replay. Doing so would feed the runner's own actions back in
  // as new sessions, which would then be promoted to flows, which would then be
  // replayed — a loop that grows the test suite with copies of itself.
  if (config.isRunningAsTest) return;

  if (config.autoStart) {
    void recorder.start();
  }
}

try {
  bootstrap();
} catch (error) {
  // A failure here must never break the page we are measuring.
  console.warn('[total-retest] recorder failed to start', error);
}
