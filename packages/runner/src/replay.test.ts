import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { WebsiteSettings, type SessionStep } from '@total-retest/shared';
import { replayFlow, rewriteOrigin, type FlowInput } from './replay.js';
import { startFixtureServer } from './fixtures/app.js';
import type { StoredResponse } from './network-stub.js';

const settings = WebsiteSettings.parse({ viewportWidth: 800, viewportHeight: 600 });

/** The recorded backend response. Distinguishable from the live server's. */
const RECORDED_LOGIN: StoredResponse = {
  method: 'POST',
  url: 'http://recorded.origin/api/login',
  normalizedUrl: 'http://recorded.origin/api/login',
  pathKey: 'POST http://recorded.origin/api/login',
  ordinal: 0,
  status: 200,
  responseHeaders: { 'content-type': 'application/json' },
  responseBody: Buffer.from(JSON.stringify({ name: 'Ada from the recording' })),
  failed: false,
};

const steps: SessionStep[] = [
  { seq: 0, tsOffsetMs: 0, type: 'navigate', value: 'http://recorded.origin/', meta: { navigationKind: 'load' } },
  {
    seq: 1,
    tsOffsetMs: 500,
    type: 'input',
    value: 'ada@example.com',
    target: { tagName: 'input', nthPath: 'body>form:nth-child(2)>input:nth-child(2)', id: 'email', name: 'email', role: 'textbox', accessibleName: 'Email address', scrollX: 0, scrollY: 0 },
    meta: {},
  },
  {
    seq: 2,
    tsOffsetMs: 900,
    type: 'input',
    target: { tagName: 'input', nthPath: 'body>form:nth-child(2)>input:nth-child(4)', id: 'password', name: 'password', scrollX: 0, scrollY: 0 },
    // No value: this was a password field and was masked at record time.
    meta: { masked: true, length: 9 },
  },
  {
    seq: 3,
    tsOffsetMs: 1400,
    type: 'click',
    target: { tagName: 'button', nthPath: 'body>form:nth-child(2)>button', testId: 'login-submit', role: 'button', accessibleName: 'Sign in', text: 'Sign in', scrollX: 0, scrollY: 0 },
    meta: {},
  },
];

function flowInput(over: Partial<FlowInput> = {}): FlowInput {
  return {
    flowId: '11111111-2222-4333-8444-555555555555',
    flowName: 'sign in',
    websiteId: '99999999-8888-4777-8666-555555555555',
    steps,
    network: [RECORDED_LOGIN],
    initialState: { localStorage: {}, sessionStorage: {}, cookies: [] },
    environment: {
      url: 'http://recorded.origin/',
      userAgent: 'Mozilla/5.0 (fixture)',
      viewportWidth: 800,
      viewportHeight: 600,
      locale: 'en-US',
      timezone: 'UTC',
    },
    recordedAt: Date.parse('2026-01-01T12:00:00Z'),
    maskSelectors: [],
    baselines: new Map(),
    ...over,
  };
}

describe('rewriteOrigin', () => {
  it('moves a recorded URL onto the deployment under test', () => {
    expect(rewriteOrigin('http://localhost:5173/login?next=/app', 'https://staging.example.com')).toBe(
      'https://staging.example.com/login?next=/app',
    );
  });

  it('preserves a base path on the target', () => {
    expect(rewriteOrigin('http://localhost:5173/settings', 'https://example.com/app/')).toBe(
      'https://example.com/app/settings',
    );
  });

  it('leaves unparseable input alone', () => {
    expect(rewriteOrigin('/relative', 'https://example.com')).toBe('/relative');
  });
});

describe('replayFlow (integration)', () => {
  let browser: Browser;
  const servers: Server[] = [];

  beforeAll(async () => {
    browser = await chromium.launch();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    for (const server of servers) server.close();
  });

  it('replays a recorded session against a live app', async () => {
    const fixture = await startFixtureServer();
    servers.push(fixture.server);

    const outcome = await replayFlow(browser, flowInput(), settings, fixture.url);

    expect(outcome.error).toBeNull();
    // No baseline existed, so this run produced one rather than passing.
    expect(outcome.status).toBe('new_baseline');
    expect(outcome.stepOutcomes).toHaveLength(4);
    expect(outcome.stepOutcomes.every((step) => step.error === null)).toBe(true);
  }, 60_000);

  it('finds each element by its most durable locator', async () => {
    const fixture = await startFixtureServer();
    servers.push(fixture.server);

    const outcome = await replayFlow(browser, flowInput(), settings, fixture.url);
    const byType = Object.fromEntries(
      outcome.stepOutcomes.map((step) => [`${step.type}:${step.stepIndex}`, step.resolvedBy]),
    );

    // The email input has an id, so `id` beats the nth-child path.
    expect(byType['input:1']).toBe('id');
    // The button carries a test id, which outranks everything.
    expect(byType['click:3']).toBe('testId');
    // Nothing fell back to a structural locator.
    expect(outcome.stepOutcomes.some((step) => step.brittle)).toBe(false);
  }, 60_000);

  it('serves the recorded backend response instead of the live one', async () => {
    const fixture = await startFixtureServer();
    servers.push(fixture.server);

    await replayFlow(browser, flowInput(), settings, fixture.url);

    // This is what makes a replay side-effect free: the real backend was never
    // called, and the application saw the response from the recording.
    expect(fixture.liveApiCalls).toEqual([]);
  }, 60_000);

  it('types a placeholder into a masked field without breaking the flow', async () => {
    const fixture = await startFixtureServer();
    servers.push(fixture.server);

    const outcome = await replayFlow(browser, flowInput(), settings, fixture.url);
    const passwordStep = outcome.stepOutcomes[2];

    // The real password was never recorded, yet the step still runs — and the
    // login still "succeeds", because its response is replayed.
    expect(passwordStep?.error).toBeNull();
    expect(passwordStep?.type).toBe('input');
  }, 60_000);

  it('passes when nothing changed', async () => {
    const fixture = await startFixtureServer();
    servers.push(fixture.server);

    const first = await replayFlow(browser, flowInput(), settings, fixture.url);
    const baselines = new Map(
      first.captures.map((capture) => [capture.stepIndex, capture.screenshot.buffer]),
    );

    const second = await replayFlow(browser, flowInput({ baselines }), settings, fixture.url);

    expect(second.status).toBe('passed');
    expect(second.maxDiffRatio).toBe(0);
  }, 90_000);

  it('fails when the page moved', async () => {
    const baselineApp = await startFixtureServer({ variant: 'baseline' });
    const changedApp = await startFixtureServer({ variant: 'changed' });
    servers.push(baselineApp.server, changedApp.server);

    const first = await replayFlow(browser, flowInput(), settings, baselineApp.url);
    const baselines = new Map(
      first.captures.map((capture) => [capture.stepIndex, capture.screenshot.buffer]),
    );

    const second = await replayFlow(browser, flowInput({ baselines }), settings, changedApp.url);

    expect(second.status).toBe('failed');
    expect(second.failedSteps).toBeGreaterThan(0);
    expect(second.maxDiffRatio).toBeGreaterThan(settings.diffThreshold);
  }, 90_000);

  it('neutralises clocks and randomness, so two runs match exactly', async () => {
    // Without the determinism shim this page differs on every load, and every
    // run of every flow that renders a timestamp would be a false failure.
    const fixture = await startFixtureServer({ showNondeterminism: true });
    servers.push(fixture.server);

    const first = await replayFlow(browser, flowInput(), settings, fixture.url);
    const baselines = new Map(
      first.captures.map((capture) => [capture.stepIndex, capture.screenshot.buffer]),
    );
    const second = await replayFlow(browser, flowInput({ baselines }), settings, fixture.url);

    expect(second.status).toBe('passed');
    expect(second.maxDiffRatio).toBe(0);
  }, 90_000);

  it('reports a call it has no recording for rather than hiding it', async () => {
    const fixture = await startFixtureServer();
    servers.push(fixture.server);

    const outcome = await replayFlow(
      browser,
      flowInput({ network: [] }), // nothing recorded at all
      settings,
      fixture.url,
    );

    // An unmocked call usually means the app gained a request the recording
    // predates, which is exactly the kind of change worth surfacing.
    expect(outcome.networkMisses.length).toBeGreaterThan(0);
    expect(outcome.networkMisses[0]?.url).toContain('/api/login');
    expect(outcome.networkMisses[0]?.handledAs).toBe('empty-200');
  }, 60_000);

  it('stops at the first step it cannot perform', async () => {
    const fixture = await startFixtureServer();
    servers.push(fixture.server);

    const outcome = await replayFlow(
      browser,
      flowInput({
        steps: [
          steps[0]!,
          {
            seq: 1,
            tsOffsetMs: 100,
            type: 'click',
            target: {
              tagName: 'button',
              nthPath: 'body>nope',
              testId: 'does-not-exist',
              scrollX: 0,
              scrollY: 0,
            },
            meta: {},
          },
          steps[3]!,
        ],
      }),
      settings,
      fixture.url,
    );

    expect(outcome.status).toBe('error');
    expect(outcome.error).toContain('does-not-exist');
    // The steps after the failure are not attempted: the page is no longer in
    // the state they assume, so running them would produce a cascade of
    // failures that all trace back to this one.
    expect(outcome.stepOutcomes).toHaveLength(2);
  }, 60_000);
});
