/**
 * Recorder configuration, read from the <script> tag that loaded us.
 *
 *   <script src="https://retest.example.com/recorder.js"
 *           data-project-key="trp_..."
 *           data-ingest-url="https://retest.example.com"></script>
 *
 * Attributes rather than a global config object so the snippet is a single
 * copy-pasteable line with nothing to initialise afterwards — which also means
 * it can be loaded synchronously, before any application code runs.
 */

export interface RecorderConfig {
  projectKey: string;
  ingestUrl: string;
  /** Begin recording as soon as the handshake succeeds. */
  autoStart: boolean;
  /** Extra selectors to mask, on top of whatever the server sends. */
  maskSelectors: string[];
  /** Set by the runner during replay so the app can branch on it. */
  isRunningAsTest: boolean;
}

/** Attribute names, kept here so the README and the code cannot drift. */
const ATTR = {
  projectKey: 'data-project-key',
  ingestUrl: 'data-ingest-url',
  autoStart: 'data-auto-start',
  mask: 'data-mask',
} as const;

/**
 * Find the script element that loaded this bundle.
 *
 * `document.currentScript` is correct and cheap, but it is null inside a module
 * or when the bundle is inlined, so fall back to searching for a script whose
 * src looks like ours.
 */
function findOwnScript(): HTMLScriptElement | null {
  const current = document.currentScript;
  if (current instanceof HTMLScriptElement) return current;

  const scripts = Array.from(document.getElementsByTagName('script'));
  return (
    scripts.find(
      (script) => script.src.includes('recorder.js') && script.hasAttribute(ATTR.projectKey),
    ) ?? null
  );
}

export function readConfig(): RecorderConfig | null {
  const script = findOwnScript();
  const projectKey = script?.getAttribute(ATTR.projectKey)?.trim();
  if (!projectKey) {
    // Without a key there is nothing to record against. Warn once rather than
    // throwing: a broken snippet must never break the host page.
    console.warn('[total-retest] no data-project-key on the recorder script; not recording');
    return null;
  }

  // Default the ingest URL to wherever the bundle itself came from, so the
  // common case needs one attribute instead of two.
  let ingestUrl = script?.getAttribute(ATTR.ingestUrl)?.trim();
  if (!ingestUrl && script?.src) {
    try {
      ingestUrl = new URL(script.src).origin;
    } catch {
      ingestUrl = undefined;
    }
  }
  if (!ingestUrl) {
    console.warn('[total-retest] could not determine the ingest URL; not recording');
    return null;
  }

  const maskAttribute = script?.getAttribute(ATTR.mask)?.trim();

  return {
    projectKey,
    ingestUrl: ingestUrl.replace(/\/$/, ''),
    autoStart: script?.getAttribute(ATTR.autoStart) !== 'false',
    maskSelectors: maskAttribute ? maskAttribute.split(',').map((s) => s.trim()).filter(Boolean) : [],
    isRunningAsTest: false,
  };
}

/**
 * A UUID, preferring the platform implementation.
 *
 * `crypto.randomUUID` needs a secure context, and staging environments are
 * often plain http, so a Math.random fallback keeps the recorder working
 * there. These ids only need to be unique within one browser session — they
 * are not a security boundary — so the weaker source is acceptable.
 */
export function uuid(): string {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef && typeof cryptoRef.randomUUID === 'function') {
    return cryptoRef.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}
