// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { describeTarget, isMasked, isStableId, nthChildPath } from './target.js';
import { buildTransformRequestFn, toNetworkRecord } from './network.js';
import { SizedQueue } from './transport.js';
import {
  fontExtension,
  parseFontSrc,
  preferredFontSrc,
  replaceFontSrc,
  resolveFontUrl,
} from './fonts.js';
import type { NetworkRequest } from '@rrweb/types';

const NO_MASKS = { maskSelectors: [] };

function render(html: string): void {
  document.body.innerHTML = html;
}

describe('isStableId', () => {
  it('accepts hand-written ids', () => {
    expect(isStableId('submit-button')).toBe(true);
    expect(isStableId('email')).toBe(true);
  });

  it('rejects ids that change on every build', () => {
    // Recording any of these as a locator produces a flow that fails on the
    // next deploy for no reason a human would recognise as a change.
    expect(isStableId(':r7:')).toBe(false); // React useId
    expect(isStableId('css-1a2b3c')).toBe(false); // CSS-in-JS
    expect(isStableId('btn-deadbeef99')).toBe(false); // content hash
    expect(isStableId('12345')).toBe(false); // bare counter
    expect(isStableId('radix-:r3:')).toBe(false); // component library
    expect(isStableId(null)).toBe(false);
    expect(isStableId('')).toBe(false);
  });
});

describe('describeTarget', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('captures every locator it can find', () => {
    render(`
      <form>
        <label for="email">Email address</label>
        <input id="email" name="email" data-testid="login-email"
               placeholder="you@example.com" type="email">
      </form>
    `);
    const input = document.querySelector('input')!;
    const descriptor = describeTarget(input, NO_MASKS);

    expect(descriptor.testId).toBe('login-email');
    expect(descriptor.id).toBe('email');
    expect(descriptor.name).toBe('email');
    expect(descriptor.role).toBe('textbox');
    expect(descriptor.placeholder).toBe('you@example.com');
    expect(descriptor.accessibleName).toBe('Email address');
    expect(descriptor.tagName).toBe('input');
    expect(descriptor.nthPath).toContain('input:nth-child');
  });

  it('prefers a real label over the markup around it', () => {
    render('<button aria-label="Delete website" id="css-9f8e7d"><span>×</span></button>');
    const descriptor = describeTarget(document.querySelector('button')!, NO_MASKS);

    expect(descriptor.accessibleName).toBe('Delete website');
    expect(descriptor.role).toBe('button');
    // The generated id must not be offered as a locator.
    expect(descriptor.id).toBeUndefined();
  });

  it('names a button by its own text', () => {
    render('<button>Sign in</button>');
    const descriptor = describeTarget(document.querySelector('button')!, NO_MASKS);
    expect(descriptor.accessibleName).toBe('Sign in');
    expect(descriptor.text).toBe('Sign in');
  });

  it('always produces an nthPath, even for an anonymous div', () => {
    render('<div><div><div>deep</div></div></div>');
    const deep = document.querySelector('div > div > div')!;
    const descriptor = describeTarget(deep, NO_MASKS);
    expect(descriptor.nthPath.length).toBeGreaterThan(0);
    expect(descriptor.nthPath.split('>').length).toBeGreaterThanOrEqual(3);
  });

  it('records structure but no content for masked elements', () => {
    render('<div data-tr-mask><button aria-label="Account 12345">Bob Smith</button></div>');
    const descriptor = describeTarget(document.querySelector('button')!, NO_MASKS);

    // Structure survives so the element can still be found...
    expect(descriptor.tagName).toBe('button');
    expect(descriptor.role).toBe('button');
    expect(descriptor.nthPath.length).toBeGreaterThan(0);
    // ...but nothing that could carry personal data leaves the browser.
    expect(descriptor.text).toBeUndefined();
    expect(descriptor.accessibleName).toBeUndefined();
    expect(descriptor.ariaLabel).toBeUndefined();
  });
});

describe('isMasked', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('always masks password inputs, with no configuration', () => {
    render('<input type="password">');
    expect(isMasked(document.querySelector('input')!, [])).toBe(true);
  });

  it('masks anything under data-tr-mask', () => {
    render('<section data-tr-mask><span id="x">secret</span></section>');
    expect(isMasked(document.getElementById('x')!, [])).toBe(true);
  });

  it('honours configured selectors', () => {
    render('<div class="pii"><input id="y"></div>');
    expect(isMasked(document.getElementById('y')!, ['.pii'])).toBe(true);
    expect(isMasked(document.getElementById('y')!, ['.other'])).toBe(false);
  });

  it('treats a malformed selector as masking rather than not', () => {
    // Failing towards capturing less is the safe direction for a config typo.
    render('<div><input id="z"></div>');
    expect(isMasked(document.getElementById('z')!, ['>>> not a selector'])).toBe(true);
  });
});

describe('nthChildPath', () => {
  it('bounds its own depth', () => {
    // A deeply nested component tree would otherwise produce an enormous
    // selector that identifies nothing useful anyway.
    let html = '<div>';
    for (let i = 0; i < 60; i += 1) html += '<div>';
    html += '<span id="deep"></span>';
    render(html);
    const segments = nthChildPath(document.getElementById('deep')!).split('>');
    expect(segments.length).toBeLessThanOrEqual(30);
  });
});

describe('network capture', () => {
  const request = (over: Partial<NetworkRequest> = {}): NetworkRequest =>
    ({
      name: 'https://api.example.com/users',
      method: 'POST',
      status: 200,
      initiatorType: 'fetch',
      duration: 42,
      requestHeaders: {},
      responseHeaders: {},
      ...over,
    }) as NetworkRequest;

  it('drops our own ingest calls, breaking the feedback loop', () => {
    // Without this the recorder records its own uploads, which enlarges the
    // next upload, which is then recorded — unbounded growth.
    const transform = buildTransformRequestFn({
      ignoreUrlPrefixes: ['https://retest.test/api/ingest'],
      redactBodyKeys: [],
    });
    expect(transform(request({ name: 'https://retest.test/api/ingest/events' }))).toBeUndefined();
    expect(transform(request())).toBeDefined();
  });

  it('redacts credential headers', () => {
    const transform = buildTransformRequestFn({ ignoreUrlPrefixes: [], redactBodyKeys: [] });
    const result = transform(
      request({ requestHeaders: { Authorization: 'Bearer sk-live-123', Accept: 'application/json' } }),
    );
    expect(result?.requestHeaders?.Authorization).toBe('[redacted]');
    expect(result?.requestHeaders?.Accept).toBe('application/json');
  });

  it('redacts sensitive JSON keys at any depth', () => {
    const transform = buildTransformRequestFn({ ignoreUrlPrefixes: [], redactBodyKeys: ['pin'] });
    const result = transform(
      request({
        requestBody: JSON.stringify({
          email: 'ada@test.com',
          password: 'hunter2',
          nested: { refresh_token: 'abc', pin: '0000', keep: 'yes' },
        }),
      }),
    );
    const body = JSON.parse(result!.requestBody as string);
    expect(body.password).toBe('[redacted]');
    expect(body.nested.refresh_token).toBe('[redacted]');
    expect(body.nested.pin).toBe('[redacted]');
    expect(body.email).toBe('ada@test.com');
    expect(body.nested.keep).toBe('yes');
  });

  it('passes non-JSON bodies through untouched', () => {
    // We cannot redact selectively inside form encoding or protobuf, and
    // dropping them would break replay for every API that uses them.
    const transform = buildTransformRequestFn({ ignoreUrlPrefixes: [], redactBodyKeys: [] });
    const result = transform(request({ requestBody: 'a=1&b=2' }));
    expect(result?.requestBody).toBe('a=1&b=2');
  });

  it('flags a transport failure rather than recording it as a success', () => {
    const failed = toNetworkRecord(request({ status: 0 }), 0, Date.now());
    expect(failed?.failed).toBe(true);
    const ok = toNetworkRecord(request({ status: 204 }), 1, Date.now());
    expect(ok?.failed).toBe(false);
  });

  it('marks an oversized body as truncated instead of dropping it silently', () => {
    const huge = 'x'.repeat(300 * 1024);
    const record = toNetworkRecord(request({ responseBody: huge }), 0, Date.now());
    expect(record?.responseBody?.truncated).toBe(true);
    expect(record?.responseBody?.byteLength).toBe(300 * 1024);
    expect(record!.responseBody!.data.length).toBeLessThan(huge.length);
  });

  it('ignores a request with no URL', () => {
    expect(toNetworkRecord(request({ name: '' }), 0, Date.now())).toBeNull();
  });
});

describe('font capture', () => {
  it('reads every file a face offers', () => {
    const entries = parseFontSrc(
      'url("/f/icons.woff2") format("woff2"), url("/f/icons.woff") format("woff"), local("Icons")',
    );
    expect(entries).toEqual([
      { url: '/f/icons.woff2', format: 'woff2' },
      { url: '/f/icons.woff', format: 'woff' },
    ]);
  });

  it('takes the smallest format first, so one download covers the face', () => {
    const order = preferredFontSrc([
      { url: '/f/a.eot' },
      { url: '/f/a.woff' },
      { url: '/f/a.woff2' },
    ]).map((entry) => entry.url);
    expect(order).toEqual(['/f/a.woff2', '/f/a.woff', '/f/a.eot']);
  });

  it('names the file type from the URL, the format keyword, or neither', () => {
    expect(fontExtension({ url: 'https://x/a.woff2?v=3#i' })).toBe('woff2');
    // Cache-busted or extensionless URLs are common; the format() keyword is
    // the only other thing that says how to serve the bytes back.
    expect(fontExtension({ url: 'https://x/font?id=7', format: 'truetype' })).toBe('ttf');
    expect(fontExtension({ url: 'https://x/font?id=7' })).toBe('');
  });

  it('replaces the whole src descriptor, leaving the rest of the face alone', () => {
    const rewritten = replaceFontSrc(
      '@font-face { font-family: icons; src: url("https://x/a.woff") format("woff"); font-weight: 400; }',
      'url(data:font/woff;base64,AAA) format("woff")',
    );
    expect(rewritten).toBe(
      '@font-face { font-family: icons; src: url(data:font/woff;base64,AAA) format("woff"); font-weight: 400; }',
    );
  });
});

describe('resolveFontUrl', () => {
  it('resolves against the stylesheet, not the page', () => {
    // The browser hands `src` back exactly as authored, so a relative url is
    // what we normally get — and CSS resolves it against the sheet's own URL.
    expect(resolveFontUrl('../f/icons.woff', 'https://cdn.example.com/css/site.css')).toBe(
      'https://cdn.example.com/f/icons.woff',
    );
    expect(resolveFontUrl('/fonts/icons.woff', 'http://localhost:3200/css/site.css')).toBe(
      'http://localhost:3200/fonts/icons.woff',
    );
  });

  it('refuses anything it could not fetch', () => {
    expect(resolveFontUrl('about:blank', 'https://x/a.css')).toBeNull();
    expect(resolveFontUrl('', '')).toBeNull();
  });
});

describe('SizedQueue', () => {
  /** ~1KB per item once serialised, so budgets are easy to reason about. */
  function fill(queue: SizedQueue, count: number): void {
    for (let i = 0; i < count; i++) queue.push({ payload: 'x'.repeat(1000) });
  }

  it('splits a batch that would exceed the request budget', () => {
    // The bug this guards: 2000 events is under every count cap and still far
    // past what the server's body parser accepts.
    const queue = new SizedQueue();
    fill(queue, 10);

    const first = queue.take(2 * 1024, 2000);
    expect(first.items.length).toBe(2);
    expect(first.bytes).toBeLessThanOrEqual(2 * 1024);
    expect(queue.length).toBe(8);
    expect(queue.byteLength).toBeGreaterThan(0);

    const rest = queue.take(1024 * 1024, 2000);
    expect(rest.items.length).toBe(8);
    expect(queue.length).toBe(0);
    expect(queue.byteLength).toBe(0);
  });

  it('still honours the item cap', () => {
    const queue = new SizedQueue();
    fill(queue, 10);
    expect(queue.take(1024 * 1024, 3).items.length).toBe(3);
  });

  it('sends an over-budget item alone rather than stalling behind it', () => {
    const queue = new SizedQueue();
    queue.push({ payload: 'x'.repeat(5000) });
    fill(queue, 2);

    const batch = queue.take(1024, 2000);
    expect(batch.items.length).toBe(1);
    expect(queue.length).toBe(2);

    // Without the escape hatch the same item is taken forever.
    expect(queue.take(1024, 2000, false).items.length).toBe(1);
  });

  it('drops what no request could ever carry', () => {
    const queue = new SizedQueue();
    queue.push({ payload: 'x'.repeat(7 * 1024 * 1024) });
    queue.push({ circular: (() => { const o: Record<string, unknown> = {}; o.self = o; return o; })() });
    expect(queue.length).toBe(0);
  });

  it('restores an unsent batch at the front, in order', () => {
    const queue = new SizedQueue();
    queue.push({ n: 1 });
    queue.push({ n: 2 });
    queue.push({ n: 3 });

    const batch = queue.take(1024 * 1024, 2);
    queue.restore(batch);

    expect(queue.length).toBe(3);
    expect(queue.take(1024 * 1024, 3).items).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect(queue.byteLength).toBe(0);
  });
});
