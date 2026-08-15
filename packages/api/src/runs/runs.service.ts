import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  flowListRunnable,
  maybeOne,
  runCancel,
  runFindById,
  runInsert,
  runListByWebsite,
  websiteFindById,
  type Pool,
} from '@total-retest/db';
import type { CreateRunRequest, RunStatus, RunTrigger } from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class RunsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /**
   * Queue a run.
   *
   * Only counts `active` flows: deprecated and disabled ones are excluded by
   * the query, so a retired flow contributes nothing to the totals and can
   * never trigger an alert.
   */
  async create(input: CreateRunRequest, trigger: RunTrigger, userId: string | null) {
    const [website] = await websiteFindById(this.pool, { id: input.websiteId });
    if (!website) throw new NotFoundException(`No website with id ${input.websiteId}`);

    const runnable = await flowListRunnable(this.pool, { websiteId: input.websiteId });
    if (runnable.length === 0) {
      throw new BadRequestException(
        'This website has no active flows. Record a session and promote it to a flow first.',
      );
    }

    const row = await maybeOne(this.pool, (client) =>
      runInsert(client, {
        websiteId: input.websiteId,
        trigger,
        targetUrl: input.targetUrl ?? website.base_url,
        commitSha: input.commitSha ?? null,
        totalFlows: runnable.length,
        createdBy: userId,
      }),
    );
    if (!row) throw new Error('Run insert returned no row');

    return {
      id: row.id,
      websiteId: row.website_id,
      trigger: row.trigger as RunTrigger,
      targetUrl: row.target_url,
      commitSha: row.commit_sha,
      status: row.status as RunStatus,
      totalFlows: row.total_flows,
      queuedAt: row.queued_at.toISOString(),
    };
  }

  async findById(id: string) {
    const row = await runFindById(this.pool, { id });
    if (!row) throw new NotFoundException(`No run with id ${id}`);
    return {
      id: row.id,
      websiteId: row.website_id,
      trigger: row.trigger as RunTrigger,
      targetUrl: row.target_url,
      commitSha: row.commit_sha,
      status: row.status as RunStatus,
      totalFlows: row.total_flows,
      passed: row.passed,
      failed: row.failed,
      errored: row.errored,
      newBaselines: row.new_baselines,
      createdBy: row.created_by,
      queuedAt: row.queued_at.toISOString(),
      startedAt: row.started_at?.toISOString() ?? null,
      finishedAt: row.finished_at?.toISOString() ?? null,
      error: row.error,
    };
  }

  async listByWebsite(websiteId: string) {
    const rows = await runListByWebsite(this.pool, { websiteId });
    return rows.map((row) => ({
      id: row.id,
      trigger: row.trigger as RunTrigger,
      targetUrl: row.target_url,
      commitSha: row.commit_sha,
      status: row.status as RunStatus,
      totalFlows: row.total_flows,
      passed: row.passed,
      failed: row.failed,
      errored: row.errored,
      newBaselines: row.new_baselines,
      queuedAt: row.queued_at.toISOString(),
      startedAt: row.started_at?.toISOString() ?? null,
      finishedAt: row.finished_at?.toISOString() ?? null,
    }));
  }

  async cancel(id: string) {
    const row = await maybeOne(this.pool, (client) => runCancel(client, { id }));
    if (!row) {
      throw new BadRequestException('That run has already finished, so there is nothing to cancel');
    }
    return this.findById(id);
  }
}
