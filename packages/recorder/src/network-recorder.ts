/**
 * Entry point for network-recorder.js — the conditional-recording variant.
 *
 * The problem it solves: deciding *whether* to record often requires knowing
 * who the user is, and finding that out takes a request. But a session is only
 * replayable if every request from page load onward was captured, so waiting
 * for that answer loses exactly the requests replay needs most.
 *
 * So this bundle starts buffering immediately and commits to nothing:
 *
 *   <script src="https://retest.example.com/network-recorder.js"></script>
 *   <script>
 *     loadUser().then(user => {
 *       if (user.isInternal) {
 *         TotalRetestNetworkRecorder.tryLoadAndStartRecorder({ projectKey: 'trp_...' });
 *       } else {
 *         TotalRetestNetworkRecorder.stopIntercepting();
 *       }
 *     });
 *   </script>
 *
 * It is a few kilobytes rather than the full recorder because it holds only a
 * bounded in-memory buffer: the real capture is rrweb's network plugin, loaded
 * later by the full bundle, which recovers everything that already happened
 * from the Performance timeline.
 */

interface BufferedRequest {
  method: string;
  url: string;
  startedAt: number;
}

/**
 * Ceiling on what we hold before a decision is made.
 *
 * If an application never calls either function, this must not grow without
 * bound. Dropping the oldest entries is the right trade: the buffer is only a
 * hint for the real recorder, which reconstructs the timeline itself.
 */
const MAX_BUFFERED = 500;

const buffer: BufferedRequest[] = [];
let intercepting = true;

const originalFetch = window.fetch;
const originalXhrOpen = XMLHttpRequest.prototype.open;

function remember(method: string, url: string): void {
  if (!intercepting) return;
  if (buffer.length >= MAX_BUFFERED) buffer.shift();
  buffer.push({ method: method.toUpperCase(), url, startedAt: Date.now() });
}

window.fetch = function patchedFetch(this: unknown, ...args: Parameters<typeof fetch>) {
  try {
    const [input, init] = args;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    remember(init?.method ?? 'GET', url);
  } catch {
    // Never let bookkeeping break the caller's request.
  }
  return originalFetch.apply(this as never, args);
};

XMLHttpRequest.prototype.open = function patchedOpen(
  this: XMLHttpRequest,
  method: string,
  url: string | URL,
  ...rest: unknown[]
) {
  try {
    remember(method, typeof url === 'string' ? url : url.href);
  } catch {
    // As above.
  }
  return (originalXhrOpen as (...a: unknown[]) => void).apply(this, [method, url, ...rest]);
};

/** Stop buffering and restore the originals. Nothing is ever sent. */
function stopIntercepting(): void {
  intercepting = false;
  buffer.length = 0;
  window.fetch = originalFetch;
  XMLHttpRequest.prototype.open = originalXhrOpen;
}

/**
 * Commit to recording: load the full bundle, which takes over from here.
 *
 * Resolves once the recorder script has loaded, or rejects if it cannot be
 * fetched — in which case we restore the originals rather than leaving the page
 * with patched globals and nothing collecting from them.
 */
function tryLoadAndStartRecorder(options: {
  projectKey: string;
  ingestUrl?: string;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const ingestUrl = (options.ingestUrl ?? inferIngestUrl()).replace(/\/$/, '');

    const script = document.createElement('script');
    script.src = `${ingestUrl}/recorder.js`;
    script.setAttribute('data-project-key', options.projectKey);
    script.setAttribute('data-ingest-url', ingestUrl);
    script.async = false;

    script.onload = () => {
      // The full bundle's network plugin has its own capture and backfills
      // page-load requests from the Performance timeline, so our buffer has
      // done its job and the patched globals must go back.
      intercepting = false;
      buffer.length = 0;
      window.fetch = originalFetch;
      XMLHttpRequest.prototype.open = originalXhrOpen;
      resolve();
    };
    script.onerror = () => {
      stopIntercepting();
      reject(new Error('[total-retest] could not load recorder.js'));
    };

    document.head.appendChild(script);
  });
}

function inferIngestUrl(): string {
  const scripts = Array.from(document.getElementsByTagName('script'));
  const own = scripts.find((script) => script.src.includes('network-recorder.js'));
  if (own?.src) {
    try {
      return new URL(own.src).origin;
    } catch {
      // fall through
    }
  }
  return location.origin;
}

export { stopIntercepting, tryLoadAndStartRecorder };

// Also exposed as a global, since this bundle is loaded by a plain script tag.
(window as unknown as Record<string, unknown>).TotalRetestNetworkRecorder = {
  stopIntercepting,
  tryLoadAndStartRecorder,
  /** Requests seen so far. Exposed for debugging a snippet installation. */
  buffered: () => buffer.slice(),
};
