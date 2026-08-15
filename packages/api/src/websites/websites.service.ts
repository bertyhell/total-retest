import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  originDelete,
  originInsert,
  originListByWebsite,
  originSetEnabled,
  websiteDelete,
  websiteFindById,
  websiteInsert,
  websiteList,
  websiteUpdate,
  maybeOne,
  type Pool,
} from '@total-retest/db';
import {
  DEFAULT_WEBSITE_SETTINGS,
  normalizeOrigin,
  WebsiteSettings,
  type AllowedOrigin,
} from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';
import { generateProjectKey } from '../common/crypto';
import { parseJsonb } from '../common/zod.pipe';
import { OriginAllowlistService } from './origin-allowlist.service';

export interface WebsiteView {
  id: string;
  name: string;
  baseUrl: string;
  projectKey: string;
  settings: WebsiteSettings;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class WebsitesService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly allowlist: OriginAllowlistService,
  ) {}

  async list(): Promise<WebsiteView[]> {
    const rows = await websiteList(this.pool);
    return rows.map((row) => this.toView(row));
  }

  async findById(id: string): Promise<WebsiteView> {
    const [row] = await websiteFindById(this.pool, { id });
    if (!row) throw new NotFoundException(`No website with id ${id}`);
    return this.toView(row);
  }

  async create(input: { name: string; baseUrl: string; settings?: Partial<WebsiteSettings> }) {
    const row = await maybeOne(this.pool, (client) =>
      websiteInsert(client, {
        name: input.name,
        baseUrl: input.baseUrl,
        projectKey: generateProjectKey(),
        settings: WebsiteSettings.parse(input.settings ?? {}),
      }),
    );
    if (!row) throw new Error('Website insert returned no row');
    await this.ensureOriginWhitelisted(row.id, input.baseUrl);
    return this.toView(row);
  }

  async update(
    id: string,
    input: { name: string; baseUrl: string; settings?: Partial<WebsiteSettings> },
  ) {
    const existing = await this.findById(id);
    const row = await maybeOne(this.pool, (client) =>
      websiteUpdate(
        client,
        {
          name: input.name,
          baseUrl: input.baseUrl,
          // Merge rather than replace, so a client that knows about fewer
          // settings than this version does cannot silently reset the ones it
          // omitted.
          settings: WebsiteSettings.parse({ ...existing.settings, ...(input.settings ?? {}) }),
        },
        { id },
      ),
    );
    if (!row) throw new NotFoundException(`No website with id ${id}`);
    await this.ensureOriginWhitelisted(row.id, input.baseUrl);
    this.allowlist.invalidate();
    return this.toView(row);
  }

  async remove(id: string): Promise<void> {
    const row = await maybeOne(this.pool, (client) => websiteDelete(client, { id }));
    if (!row) throw new NotFoundException(`No website with id ${id}`);
    this.allowlist.invalidate();
  }

  // ── Whitelist ────────────────────────────────────────────────────────────

  async listOrigins(websiteId: string): Promise<AllowedOrigin[]> {
    const rows = await originListByWebsite(this.pool, { websiteId });
    return rows.map((row) => ({
      id: row.id,
      websiteId: row.website_id,
      origin: row.origin,
      wildcard: row.wildcard,
      enabled: row.enabled,
      createdAt: row.created_at.toISOString(),
    }));
  }

  /**
   * Add an origin to the whitelist.
   *
   * The input is normalised before storage so `HTTPS://Example.com:443/` and
   * `https://example.com` cannot both exist and disagree about whether a site
   * may record.
   */
  async addOrigin(websiteId: string, rawOrigin: string): Promise<AllowedOrigin> {
    await this.findById(websiteId);

    const origin = normalizeOrigin(rawOrigin);
    if (!origin) {
      throw new BadRequestException(
        `"${rawOrigin}" is not a usable origin. Expected something like https://app.example.com ` +
          'or https://*.example.com (http and https only).',
      );
    }

    const wildcard = origin.includes('://*.');
    try {
      const row = await maybeOne(this.pool, (client) =>
        originInsert(client, { websiteId, origin, wildcard, enabled: true }),
      );
      if (!row) throw new Error('Origin insert returned no row');
      this.allowlist.invalidate();
      return {
        id: row.id,
        websiteId: row.website_id,
        origin: row.origin,
        wildcard: row.wildcard,
        enabled: row.enabled,
        createdAt: row.created_at.toISOString(),
      };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(`${origin} is already on this website's whitelist`);
      }
      throw error;
    }
  }

  async setOriginEnabled(id: string, enabled: boolean): Promise<AllowedOrigin> {
    const row = await maybeOne(this.pool, (client) =>
      originSetEnabled(client, { enabled }, { id }),
    );
    if (!row) throw new NotFoundException(`No allowed origin with id ${id}`);
    this.allowlist.invalidate();
    return {
      id: row.id,
      websiteId: row.website_id,
      origin: row.origin,
      wildcard: row.wildcard,
      enabled: row.enabled,
      createdAt: row.created_at.toISOString(),
    };
  }

  async removeOrigin(id: string): Promise<void> {
    const row = await maybeOne(this.pool, (client) => originDelete(client, { id }));
    if (!row) throw new NotFoundException(`No allowed origin with id ${id}`);
    this.allowlist.invalidate();
  }

  /**
   * Run the real server-side whitelist check for an origin.
   *
   * Powers the dashboard's "test this origin" button. It deliberately calls the
   * same code path ingest uses rather than re-implementing the comparison, so
   * the answer shown in the UI cannot drift from the answer that matters.
   */
  async testOrigin(websiteId: string, rawOrigin: string) {
    const website = await this.findById(websiteId);
    const normalized = normalizeOrigin(rawOrigin);
    const allowed = normalized
      ? await this.allowlist.isAllowed(website.projectKey, normalized)
      : false;
    return { origin: rawOrigin, normalized, allowed };
  }

  /**
   * Whitelist a website's own base URL, ignoring the case where it's already there.
   *
   * Without this, a freshly created website can't record anything until someone
   * remembers the separate "add origin" step for the exact URL they just typed in.
   */
  private async ensureOriginWhitelisted(websiteId: string, rawBaseUrl: string): Promise<void> {
    const origin = normalizeOrigin(rawBaseUrl);
    if (!origin) return;

    const wildcard = origin.includes('://*.');
    try {
      await maybeOne(this.pool, (client) =>
        originInsert(client, { websiteId, origin, wildcard, enabled: true }),
      );
      this.allowlist.invalidate();
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }

  private toView(row: {
    id: string;
    name: string;
    base_url: string;
    project_key: string;
    settings: unknown;
    created_at: Date;
    updated_at: Date;
  }): WebsiteView {
    return {
      id: row.id,
      name: row.name,
      baseUrl: row.base_url,
      projectKey: row.project_key,
      // jsonb arrives as `any` from TypeSQL; this is where it becomes a type
      // again. Defaults fill in for rows written by an older version.
      settings: parseJsonb(WebsiteSettings, row.settings ?? DEFAULT_WEBSITE_SETTINGS, 'website settings'),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}
