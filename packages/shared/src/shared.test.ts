import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { buildFlowSignature, normalizePathForSignature } from './ai.js';
import { normalizeUrl, pathMatchKey } from './network.js';
import { channelKindFromUrl, previewAppriseUrl } from './notification.js';
import type { SessionStep } from './steps.js';
import { SessionStep as SessionStepSchema } from './steps.js';
import { IngestEventsRequest, StartSessionRequest } from './ingest.js';
import { normalizeOrigin, originMatches, WebsiteSettings } from './website.js';

// Typed as the schema's *input*, not its output: fields with `.default()` are
// optional going in and present coming out, and parse() is what bridges them.
const step = (partial: Partial<z.input<typeof SessionStepSchema>>): SessionStep =>
  SessionStepSchema.parse({ seq: 0, tsOffsetMs: 0, type: 'click', ...partial });

describe('normalizeOrigin', () => {
  it('lowercases and strips default ports', () => {
    expect(normalizeOrigin('HTTPS://Example.com:443/')).toBe('https://example.com');
    expect(normalizeOrigin('http://Example.com:80')).toBe('http://example.com');
  });

  it('keeps non-default ports', () => {
    expect(normalizeOrigin('http://localhost:5173')).toBe('http://localhost:5173');
  });

  it('assumes https for a bare host', () => {
    expect(normalizeOrigin('example.com')).toBe('https://example.com');
  });

  it('round-trips wildcards', () => {
    expect(normalizeOrigin('https://*.example.com')).toBe('https://*.example.com');
    expect(normalizeOrigin('*.example.com')).toBe('https://*.example.com');
  });

  it('rejects junk and non-http schemes', () => {
    expect(normalizeOrigin('')).toBeNull();
    expect(normalizeOrigin('   ')).toBeNull();
    expect(normalizeOrigin('javascript://alert(1)')).toBeNull();
    expect(normalizeOrigin('ftp://example.com')).toBeNull();
  });
});

describe('originMatches', () => {
  const exact = { origin: 'https://app.example.com', wildcard: false, enabled: true };
  const wild = { origin: 'https://*.example.com', wildcard: true, enabled: true };

  it('matches an exact origin', () => {
    expect(originMatches('https://app.example.com', exact)).toBe(true);
  });

  it('does not match a different scheme, host or port', () => {
    expect(originMatches('http://app.example.com', exact)).toBe(false);
    expect(originMatches('https://evil.example.com', exact)).toBe(false);
    expect(originMatches('https://app.example.com:8443', exact)).toBe(false);
  });

  it('matches exactly one wildcard label', () => {
    expect(originMatches('https://app.example.com', wild)).toBe(true);
    expect(originMatches('https://staging.example.com', wild)).toBe(true);
  });

  it('refuses deeper subdomains, so an attacker-controlled host cannot record', () => {
    expect(originMatches('https://a.b.example.com', wild)).toBe(false);
  });

  it('refuses a suffix that merely ends the same way', () => {
    expect(originMatches('https://notexample.com', wild)).toBe(false);
    expect(originMatches('https://example.com', wild)).toBe(false);
  });

  it('never matches a disabled entry', () => {
    expect(originMatches('https://app.example.com', { ...exact, enabled: false })).toBe(false);
    expect(originMatches('https://app.example.com', { ...wild, enabled: false })).toBe(false);
  });
});

describe('normalizeUrl', () => {
  it('drops cache busters and the fragment, and sorts params', () => {
    expect(normalizeUrl('https://api.example.com/users?b=2&_=99999&a=1#frag')).toBe(
      'https://api.example.com/users?a=1&b=2',
    );
  });

  it('returns unparseable input untouched', () => {
    expect(normalizeUrl('not a url')).toBe('not a url');
  });

  it('honours a custom volatile list', () => {
    expect(normalizeUrl('https://x.test/a?keep=1&sid=abc', ['sid'])).toBe(
      'https://x.test/a?keep=1',
    );
  });
});

describe('pathMatchKey', () => {
  it('reduces to method, origin and path', () => {
    expect(pathMatchKey('get', 'https://api.test/v1/users?page=2')).toBe(
      'GET https://api.test/v1/users',
    );
  });
});

describe('normalizePathForSignature', () => {
  it('replaces uuid, numeric and long hex segments', () => {
    expect(normalizePathForSignature('/websites/6f1c8e2a-1111-4222-8333-444455556666/flows')).toBe(
      '/websites/:id/flows',
    );
    expect(normalizePathForSignature('/orders/12345')).toBe('/orders/:id');
    expect(normalizePathForSignature('/blob/deadbeefdeadbeefcafe')).toBe('/blob/:id');
  });

  it('drops origin and query', () => {
    expect(normalizePathForSignature('https://app.test/Dashboard?tab=runs')).toBe('/dashboard');
  });
});

describe('buildFlowSignature', () => {
  it('is identical for two recordings of the same journey with different data', () => {
    const journey = (email: string, id: string): SessionStep[] => [
      step({ seq: 0, type: 'navigate', value: 'https://app.test/login' }),
      step({
        seq: 1,
        type: 'input',
        value: email,
        target: { tagName: 'input', nthPath: 'body>form>input:nth-child(1)', name: 'email' },
      }),
      step({
        seq: 2,
        type: 'click',
        target: { tagName: 'button', nthPath: 'body>form>button', text: 'Sign in' },
      }),
      step({ seq: 3, type: 'navigate', value: `https://app.test/websites/${id}` }),
    ];

    const a = buildFlowSignature(journey('ada@test.com', '11111111-2222-4333-8444-555555555555'));
    const b = buildFlowSignature(journey('bob@other.com', '99999999-8888-4777-8666-555555555555'));

    expect(a).toBe(b);
    expect(a).toBe('nav /login → type[email] → click[sign in] → nav /websites/:id');
  });

  it('differs for a genuinely different journey', () => {
    const login = buildFlowSignature([
      step({ seq: 0, type: 'navigate', value: '/login' }),
      step({ seq: 1, type: 'click', target: { tagName: 'button', nthPath: 'b', text: 'Sign in' } }),
    ]);
    const settings = buildFlowSignature([
      step({ seq: 0, type: 'navigate', value: '/settings' }),
      step({ seq: 1, type: 'click', target: { tagName: 'button', nthPath: 'b', text: 'Save' } }),
    ]);
    expect(login).not.toBe(settings);
  });

  it('ignores scrolling and resizing, which do not identify a journey', () => {
    const withNoise = buildFlowSignature([
      step({ seq: 0, type: 'navigate', value: '/a' }),
      step({ seq: 1, type: 'scroll', meta: { scrollY: 400 } }),
      step({ seq: 2, type: 'resize', meta: { width: 800, height: 600 } }),
      step({ seq: 3, type: 'click', target: { tagName: 'a', nthPath: 'a', text: 'Next' } }),
    ]);
    expect(withNoise).toBe('nav /a → click[next]');
  });

  it('collapses repeated identical actions', () => {
    const signature = buildFlowSignature([
      step({
        seq: 0,
        type: 'input',
        value: 'a',
        target: { tagName: 'input', nthPath: 'i', name: 'search' },
      }),
      step({
        seq: 1,
        type: 'input',
        value: 'ab',
        target: { tagName: 'input', nthPath: 'i', name: 'search' },
      }),
      step({
        seq: 2,
        type: 'input',
        value: 'abc',
        target: { tagName: 'input', nthPath: 'i', name: 'search' },
      }),
    ]);
    expect(signature).toBe('type[search]');
  });

  it('prefers the accessible name over raw markup', () => {
    const signature = buildFlowSignature([
      step({
        seq: 0,
        type: 'click',
        target: {
          tagName: 'button',
          nthPath: 'b',
          accessibleName: 'Delete website',
          id: 'btn-2f9a',
          text: 'x',
        },
      }),
    ]);
    expect(signature).toBe('click[delete website]');
  });
});

describe('apprise url helpers', () => {
  it('classifies known schemes', () => {
    expect(channelKindFromUrl('slack://a/b/c')).toBe('slack');
    expect(channelKindFromUrl('mailto://u:p@smtp.test')).toBe('email');
    expect(channelKindFromUrl('json://example.com/hook')).toBe('webhook');
    expect(channelKindFromUrl('ntfy://topic')).toBe('other');
  });

  it('keeps a real hostname but drops the credentials in front of it', () => {
    expect(previewAppriseUrl('mailto://user:hunter2@smtp.example.com?to=a@b.c')).toBe(
      'mailto://smtp.example.com/…',
    );
    expect(previewAppriseUrl('json://hooks.example.com:8443/retest')).toBe(
      'json://hooks.example.com/…',
    );
  });

  it('hides the authority when it is a token rather than a host', () => {
    // slack:// puts a secret exactly where a hostname would go.
    expect(previewAppriseUrl('slack://TokenA/TokenB/TokenC')).toBe('slack://…');
    expect(previewAppriseUrl('slack://botname@TokenA/TokenB/TokenC')).toBe('slack://…');
    expect(previewAppriseUrl('discord://webhook_id/webhook_token')).toBe('discord://…');
  });

  it('survives junk without throwing', () => {
    expect(previewAppriseUrl('')).toBe('…');
    expect(previewAppriseUrl('slack://')).toBe('slack://…');
  });
});

describe('untrusted ingest payloads', () => {
  it('rejects an oversized step batch', () => {
    const tooMany = Array.from({ length: 501 }, (_, i) =>
      SessionStepSchema.parse({ seq: i, tsOffsetMs: i, type: 'click' }),
    );
    const result = IngestEventsRequest.safeParse({
      sessionId: '11111111-2222-4333-8444-555555555555',
      steps: tooMany,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a non-uuid session id', () => {
    expect(IngestEventsRequest.safeParse({ sessionId: 'nope', steps: [] }).success).toBe(false);
  });

  it('requires a full environment on session start', () => {
    expect(
      StartSessionRequest.safeParse({
        clientSessionId: '11111111-2222-4333-8444-555555555555',
        initialState: {},
        environment: { url: 'https://a.test' },
      }).success,
    ).toBe(false);
  });
});

describe('WebsiteSettings', () => {
  it('fills every default, so an old row stays valid as settings grow', () => {
    const parsed = WebsiteSettings.parse({});
    expect(parsed.diffThreshold).toBe(0.001);
    expect(parsed.onNetworkMiss).toBe('empty-200');
    expect(parsed.aiAutoPromote).toBe(false);
  });
});
