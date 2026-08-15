import { gunzipSync } from 'node:zlib';
import { Controller, Get, Inject, NotFoundException, Param } from '@nestjs/common';
import {
  networkListSummary,
  rrwebListBySession,
  sessionFindById,
  sessionListByWebsite,
  stepListBySession,
  type Pool,
} from '@total-retest/db';
import { PG_POOL } from '../db/db.module';

@Controller('api')
export class SessionsController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get('websites/:websiteId/sessions')
  async list(@Param('websiteId') websiteId: string) {
    const rows = await sessionListByWebsite(this.pool, { websiteId });
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      status: row.status,
      url: (row.environment as { url?: string })?.url ?? null,
      stepCount: row.step_count,
      networkCount: row.network_count,
      rrwebEventCount: row.rrweb_event_count,
      startedAt: row.started_at.toISOString(),
      endedAt: row.ended_at?.toISOString() ?? null,
      triaged: row.triaged_at !== null,
    }));
  }

  /** Steps and network interleaved, which is how the timeline reads. */
  @Get('sessions/:id')
  async findOne(@Param('id') id: string) {
    const [session] = await sessionFindById(this.pool, { id });
    if (!session) throw new NotFoundException(`No session with id ${id}`);

    const [steps, network] = await Promise.all([
      stepListBySession(this.pool, { sessionId: id }),
      networkListSummary(this.pool, { sessionId: id }),
    ]);

    return {
      id: session.id,
      websiteId: session.website_id,
      label: session.label,
      status: session.status,
      environment: session.environment,
      startedAt: session.started_at.toISOString(),
      endedAt: session.ended_at?.toISOString() ?? null,
      triaged: session.triaged_at !== null,
      steps: steps.map((row) => ({
        seq: row.seq,
        tsOffsetMs: row.ts_offset_ms,
        type: row.type,
        target: row.target,
        value: row.value,
        meta: row.meta,
      })),
      network: network.map((row) => ({
        seq: row.seq,
        tsOffsetMs: row.ts_offset_ms,
        method: row.method,
        url: row.url,
        status: row.status,
        durationMs: row.duration_ms,
        failed: row.failed,
      })),
    };
  }

  /**
   * The rrweb stream, decompressed and flattened for rrweb-player.
   *
   * Served from its own endpoint because it is one to two orders of magnitude
   * larger than everything else about a session, and is only wanted when
   * somebody actually opens the player.
   */
  @Get('sessions/:id/rrweb')
  async rrweb(@Param('id') id: string) {
    const chunks = await rrwebListBySession(this.pool, { sessionId: id });
    const events: unknown[] = [];
    for (const chunk of chunks) {
      const raw = gunzipSync(chunk.events as unknown as Buffer).toString('utf8');
      events.push(...(JSON.parse(raw) as unknown[]));
    }
    return { events };
  }
}
