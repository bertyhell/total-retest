import { z } from 'zod';

/**
 * Notifications are delivered through Apprise, which fans one POST out to
 * Slack, SMTP, generic webhooks and ~120 other services. Total Retest stores
 * routing and an audit trail; it implements no transports of its own.
 */

export const NotificationEvent = z.enum([
  /** A run finished with at least `minFailures` failing results. */
  'run_failed',
  /** A run passed after the previous run for that website failed. */
  'run_recovered',
  /** The run itself broke — runner crash, unreachable target URL. */
  'run_error',
]);
export type NotificationEvent = z.infer<typeof NotificationEvent>;

/**
 * Recognised Apprise URL schemes, used only to pick an icon and to give a
 * useful error before we hand the URL to Apprise. Anything Apprise supports
 * works; `other` is the catch-all.
 */
export const ChannelKind = z.enum(['slack', 'email', 'webhook', 'discord', 'teams', 'other']);
export type ChannelKind = z.infer<typeof ChannelKind>;

export const NotificationChannel = z.object({
  id: z.string().uuid(),
  websiteId: z.string().uuid(),
  name: z.string().max(255),
  kind: ChannelKind,
  /**
   * Never returned by the API — the stored value is AES-256-GCM encrypted and
   * usually contains a credential. The UI shows `urlPreview` instead.
   */
  urlPreview: z.string().max(255),
  events: z.array(NotificationEvent).min(1).max(10),
  /** Don't alert unless at least this many results failed. */
  minFailures: z.number().int().positive().default(1),
  enabled: z.boolean().default(true),
  createdAt: z.string(),
});
export type NotificationChannel = z.infer<typeof NotificationChannel>;

export const CreateChannelRequest = z.object({
  websiteId: z.string().uuid(),
  name: z.string().min(1).max(255),
  /**
   * An Apprise URL, e.g.
   *   slack://TokenA/TokenB/TokenC
   *   mailto://user:pass@smtp.example.com?to=team@example.com
   *   json://example.com/hooks/retest
   * See https://github.com/caronc/apprise/wiki for every supported scheme.
   */
  url: z.string().min(1).max(2048),
  events: z.array(NotificationEvent).min(1).max(10).default(['run_failed']),
  minFailures: z.number().int().positive().default(1),
  enabled: z.boolean().default(true),
});
export type CreateChannelRequest = z.infer<typeof CreateChannelRequest>;

export const UpdateChannelRequest = CreateChannelRequest.partial().omit({ websiteId: true });
export type UpdateChannelRequest = z.infer<typeof UpdateChannelRequest>;

export const DeliveryStatus = z.enum(['pending', 'sent', 'failed']);
export type DeliveryStatus = z.infer<typeof DeliveryStatus>;

/** How many times a delivery is retried before it is marked failed for good. */
export const MAX_DELIVERY_ATTEMPTS = 3;

/**
 * Guess the channel kind from an Apprise URL scheme, for the UI's icon and
 * grouping. Purely cosmetic — delivery does not depend on getting this right.
 */
export function channelKindFromUrl(url: string): ChannelKind {
  const scheme = url.split('://', 1)[0]?.toLowerCase() ?? '';
  if (scheme.startsWith('slack')) return 'slack';
  if (scheme === 'mailto' || scheme === 'mailtos') return 'email';
  if (scheme.startsWith('discord')) return 'discord';
  if (scheme.startsWith('msteams')) return 'teams';
  if (scheme === 'json' || scheme === 'jsons' || scheme === 'xml' || scheme === 'form') {
    return 'webhook';
  }
  return 'other';
}

/** Looks like a real hostname rather than an opaque token. */
const HOSTNAME_SHAPE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

/**
 * A loggable, non-secret rendering of an Apprise URL.
 *
 * Apprise puts credentials in the authority section, but *which* part is the
 * credential varies wildly by scheme: `mailto://user:pass@host` has a real
 * host, while `slack://TokenA/TokenB/TokenC` has a secret exactly where a host
 * would go. So we only reveal the authority when it actually looks like a
 * hostname, and fall back to the bare scheme otherwise. Showing less is the
 * right failure mode — the channel's `name` is what users identify it by.
 */
export function previewAppriseUrl(url: string): string {
  const separatorIndex = url.indexOf('://');
  if (separatorIndex === -1) return '…';

  const scheme = url.slice(0, separatorIndex);
  const rest = url.slice(separatorIndex + 3);
  if (!rest) return `${scheme}://…`;

  // Only look for credentials inside the authority. A trailing `?to=a@b.c`
  // also contains an '@', and searching the whole string would mistake the
  // query for the credential separator.
  const authorityEnd = rest.search(/[/?#]/);
  const authority = authorityEnd === -1 ? rest : rest.slice(0, authorityEnd);
  const host = authority.includes('@')
    ? authority.slice(authority.lastIndexOf('@') + 1)
    : authority;
  const withoutPort = host.replace(/:\d+$/, '');

  return HOSTNAME_SHAPE.test(withoutPort) ? `${scheme}://${withoutPort}/…` : `${scheme}://…`;
}
