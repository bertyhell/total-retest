import { Inject, Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import {
  baselineCurrentForFlow,
  baselineHistory,
  baselineInsert,
  baselineSupersede,
  maybeOne,
  resultFindById,
  resultListByRun,
  resultSetStatus,
  screenshotListByResult,
  withTransaction,
  type Pool,
} from '@total-retest/db';
import { StepOutcome, type NetworkMiss, type ResultStatus } from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';

export interface ResultDetail {
  id: string;
  runId: string;
  flowId: string;
  flowName: string;
  flowStatus: string;
  websiteId: string;
  status: ResultStatus;
  stepCount: number;
  failedSteps: number;
  maxDiffRatio: number | null;
  durationMs: number | null;
  error: string | null;
  stepOutcomes: StepOutcome[];
  networkMisses: NetworkMiss[];
  targetUrl: string;
  commitSha: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  steps: ResultStepView[];
}

export interface ResultStepView {
  stepIndex: number;
  actualScreenshotId: string | null;
  diffScreenshotId: string | null;
  baselineScreenshotId: string | null;
  diffRatio: number | null;
  diffPixels: number | null;
  failed: boolean;
}

@Injectable()
export class ResultsService {
  private readonly logger = new Logger(ResultsService.name);

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async listByRun(runId: string) {
    const rows = await resultListByRun(this.pool, { runId });
    return rows.map((row) => ({
      id: row.id,
      flowId: row.flow_id,
      flowName: row.flow_name,
      flowStatus: row.flow_status,
      status: row.status as ResultStatus,
      stepCount: row.step_count,
      failedSteps: row.failed_steps,
      maxDiffRatio: row.max_diff_ratio,
      durationMs: row.duration_ms,
      error: row.error,
      networkMisses: (row.network_misses ?? []) as NetworkMiss[],
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at?.toISOString() ?? null,
    }));
  }

  /**
   * Everything the diff viewer needs for one result.
   *
   * Joins this run's actual and diff images against the flow's *current*
   * baselines, so the viewer can show before, after and the difference without
   * three round trips.
   */
  async findById(id: string): Promise<ResultDetail> {
    const [row] = await resultFindById(this.pool, { id });
    if (!row) throw new NotFoundException(`No result with id ${id}`);

    const screenshots = await screenshotListByResult(this.pool, { resultId: id });
    const baselines = await baselineCurrentForFlow(this.pool, { flowId: row.flow_id });
    const baselineByStep = new Map(baselines.map((b) => [b.step_index, b.screenshot_id]));

    const outcomes = (row.step_outcomes ?? []) as StepOutcome[];
    const failedByStep = new Map(
      outcomes.filter((o) => o.diffRatio !== null).map((o, index) => [index, o.failed]),
    );

    const byStep = new Map<number, ResultStepView>();
    for (const shot of screenshots) {
      const view = byStep.get(shot.step_index) ?? {
        stepIndex: shot.step_index,
        actualScreenshotId: null,
        diffScreenshotId: null,
        baselineScreenshotId: baselineByStep.get(shot.step_index) ?? null,
        diffRatio: null,
        diffPixels: null,
        failed: failedByStep.get(shot.step_index) ?? false,
      };
      if (shot.kind === 'actual') {
        view.actualScreenshotId = shot.id;
        view.diffRatio = shot.diff_ratio;
        view.diffPixels = shot.diff_pixels;
      } else {
        view.diffScreenshotId = shot.id;
      }
      byStep.set(shot.step_index, view);
    }

    return {
      id: row.id,
      runId: row.run_id,
      flowId: row.flow_id,
      flowName: row.flow_name,
      flowStatus: row.flow_status,
      websiteId: row.website_id,
      status: row.status as ResultStatus,
      stepCount: row.step_count,
      failedSteps: row.failed_steps,
      maxDiffRatio: row.max_diff_ratio,
      durationMs: row.duration_ms,
      error: row.error,
      stepOutcomes: outcomes,
      networkMisses: (row.network_misses ?? []) as NetworkMiss[],
      targetUrl: row.target_url,
      commitSha: row.commit_sha,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at?.toISOString() ?? null,
      reviewNote: row.review_note,
      createdAt: row.created_at.toISOString(),
      steps: [...byStep.values()].sort((a, b) => a.stepIndex - b.stepIndex),
    };
  }

  /**
   * Mark a failing result as correct.
   *
   * This is the feature that makes the whole tool usable when a product is
   * actually changing: a diff is not a verdict, it is a question, and this is
   * the answer "yes, that is how it should look now".
   *
   * Approving promotes this run's actual screenshots to be the flow's baseline.
   * Nothing is overwritten — the previous baseline row is stamped
   * `superseded_at` and kept, so the dashboard can show when a baseline changed
   * and who changed it. Because screenshots are content-addressed, promotion is
   * a reference update rather than a file copy.
   */
  async approve(
    resultId: string,
    userId: string,
    options: { stepIndex?: number; note?: string } = {},
  ): Promise<ResultDetail> {
    const detail = await this.findById(resultId);

    const targets =
      options.stepIndex === undefined
        ? detail.steps
        : detail.steps.filter((step) => step.stepIndex === options.stepIndex);

    if (targets.length === 0) {
      throw new BadRequestException(
        options.stepIndex === undefined
          ? 'This result has no screenshots to approve'
          : `This result has no step ${options.stepIndex}`,
      );
    }

    await withTransaction(this.pool, async (client) => {
      for (const step of targets) {
        const screenshotId = step.actualScreenshotId;
        if (!screenshotId) continue;

        // Supersede before inserting: the partial unique index allows exactly
        // one current baseline per (flow, step), so the other order would
        // violate it. Both happen in one transaction, so a failure between them
        // cannot leave the flow with no baseline at all.
        //
        // Wrapped in maybeOne because this matches nothing the first time a
        // step is approved — the normal case for a newly added step.
        await maybeOne(client, (c) =>
          baselineSupersede(
            c,
            { supersededBy: null },
            { flowId: detail.flowId, stepIndex: step.stepIndex },
          ),
        );

        await maybeOne(client, (c) =>
          baselineInsert(c, {
            flowId: detail.flowId,
            stepIndex: step.stepIndex,
            screenshotId,
            runId: detail.runId,
            approvedBy: userId,
            note: options.note ?? null,
          }),
        );
      }

      // A partial approval leaves the result failing: some steps are still
      // unexplained, and calling the whole thing approved would hide them.
      const remainingFailures =
        options.stepIndex === undefined
          ? 0
          : detail.steps.filter((step) => step.failed && step.stepIndex !== options.stepIndex).length;

      await maybeOne(client, (c) =>
        resultSetStatus(
          c,
          {
            status: remainingFailures > 0 ? 'failed' : 'approved',
            reviewedBy: userId,
            note: options.note ?? null,
          },
          { id: resultId },
        ),
      );
    });

    this.logger.log(
      `Result ${resultId} approved by ${userId}` +
        (options.stepIndex === undefined ? ' (all steps)' : ` (step ${options.stepIndex})`),
    );
    return this.findById(resultId);
  }

  /**
   * Record that a failure is a genuine bug.
   *
   * Deliberately does not change the status: the flow is still failing and
   * should keep failing until the application is fixed. What this adds is the
   * note explaining that somebody looked and it is real, so the next person
   * does not have to work it out again.
   */
  async reject(resultId: string, userId: string, note?: string): Promise<ResultDetail> {
    const detail = await this.findById(resultId);
    await maybeOne(this.pool, (client) =>
      resultSetStatus(
        client,
        { status: detail.status, reviewedBy: userId, note: note ?? 'Confirmed as a real bug' },
        { id: resultId },
      ),
    );
    return this.findById(resultId);
  }

  /** Every baseline a flow has ever had, current first. */
  async history(flowId: string) {
    const rows = await baselineHistory(this.pool, { flowId });
    return rows.map((row) => ({
      id: row.id,
      stepIndex: row.step_index,
      screenshotId: row.screenshot_id,
      runId: row.run_id,
      approvedAt: row.approved_at.toISOString(),
      approvedByEmail: row.approved_by_email,
      note: row.note,
      supersededAt: row.superseded_at?.toISOString() ?? null,
      current: row.superseded_at === null,
    }));
  }
}
