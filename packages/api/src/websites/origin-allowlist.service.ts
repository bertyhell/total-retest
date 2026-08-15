import { Inject, Injectable } from '@nestjs/common';
import { originFindAnyEnabled, originListEnabledForKey, type Pool } from '@total-retest/db';
import { normalizeOrigin, originMatches } from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';

interface CachedAllowlist {
  websiteId: string;
  entries: { origin: string; wildcard: boolean; enabled: boolean }[];
  expiresAt: number;
}

/**
 * How long an allowlist is cached.
 *
 * Short on purpose. This is consulted on every ingest request and on every CORS
 * preflight, so a database round trip per call would be wasteful — but removing
 * an origin is a security action, and waiting minutes for it to take effect
 * would be worse. Five seconds keeps both honest, and writes invalidate
 * directly anyway.
 */
const CACHE_TTL_MS = 5_000;

/**
 * The recording whitelist.
 *
 * Only origins registered here may store user flows. This service is the single
 * source of truth for that decision, consulted by two independent layers:
 *
 *   1. the CORS handler, which refuses to echo `Access-Control-Allow-Origin`
 *      for an unlisted origin, so a browser cannot complete the request; and
 *   2. the ingest guard, which re-checks server-side, because a browser is not
 *      a security boundary and curl ignores CORS entirely.
 *
 * A third layer lives in the recorder itself, which fails closed if its
 * handshake comes back negative. Any one of the three is sufficient; all three
 * exist so that a mistake in one is not a breach.
 */
@Injectable()
export class OriginAllowlistService {
  private readonly cache = new Map<string, CachedAllowlist>();

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /**
   * Resolve a project key and origin to a website id, or null if not allowed.
   *
   * Returns null — rather than throwing — for every failure mode (unknown key,
   * unlisted origin, unparseable origin), because the caller must not be able
   * to tell them apart. Distinguishing "no such project" from "origin not
   * whitelisted" would let anyone enumerate valid project keys.
   */
  async resolve(projectKey: string, rawOrigin: string | undefined): Promise<string | null> {
    if (!rawOrigin) return null;

    const origin = normalizeOrigin(rawOrigin);
    if (!origin) return null;

    const allowlist = await this.load(projectKey);
    if (!allowlist) return null;

    const allowed = allowlist.entries.some((entry) => originMatches(origin, entry));
    return allowed ? allowlist.websiteId : null;
  }

  /** True when this origin may record against this project key. */
  async isAllowed(projectKey: string, rawOrigin: string | undefined): Promise<boolean> {
    return (await this.resolve(projectKey, rawOrigin)) !== null;
  }

  /**
   * True when this origin is whitelisted for *any* website.
   *
   * Used only to answer CORS preflights. A preflight carries the Origin but
   * not the value of the project-key header — browsers send header *names* in
   * `Access-Control-Request-Headers`, never values — so the precise
   * origin-to-project check is impossible at that point.
   *
   * This does not weaken anything. A preflight grants "you may send this
   * request", not "your data will be accepted": the real POST still passes
   * through IngestGuard, which checks this exact origin against the specific
   * project key. An origin whitelisted for website A that then posts website
   * B's key is rejected there.
   */
  async isAllowedForAnyWebsite(rawOrigin: string): Promise<boolean> {
    const origin = normalizeOrigin(rawOrigin);
    if (!origin) return false;

    // The SQL LIKE is only a coarse index-friendly pre-filter; it would also
    // match `a.b.example.com` against `*.example.com`, which our rule rejects.
    // The authoritative decision is always originMatches.
    const candidates = await originFindAnyEnabled(this.pool, { origin });
    return candidates.some((entry) =>
      originMatches(origin, {
        origin: entry.origin,
        wildcard: entry.wildcard,
        enabled: entry.enabled,
      }),
    );
  }

  /**
   * Drop cached entries for a website.
   *
   * Called whenever origins change so that revoking access is immediate rather
   * than eventually-consistent. The cache is keyed by project key, which we may
   * not have to hand, so this clears everything — the map holds one entry per
   * website and repopulating it is a single indexed query.
   */
  invalidate(): void {
    this.cache.clear();
  }

  private async load(projectKey: string): Promise<CachedAllowlist | null> {
    const cached = this.cache.get(projectKey);
    if (cached && cached.expiresAt > Date.now()) return cached;

    const rows = await originListEnabledForKey(this.pool, { projectKey });
    const websiteId = rows[0]?.website_id;
    if (!websiteId) {
      // Unknown key, or a website with no enabled origins. Either way nothing
      // may record, and there is nothing worth caching.
      this.cache.delete(projectKey);
      return null;
    }

    const entry: CachedAllowlist = {
      websiteId,
      entries: rows.map((row) => ({
        origin: row.origin,
        wildcard: row.wildcard,
        enabled: row.enabled,
      })),
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
    this.cache.set(projectKey, entry);
    return entry;
  }
}
