import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { runNeedingNotification, runPreviousCompleted, type Pool } from '@total-retest/db';
import type { NotificationEvent } from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';
import { NotificationsService } from './notifications.service';
import { AppriseClient } from './apprise.client';

/** How often to look for runs that have finished but not yet notified. */
const POLL_INTERVAL_MS = 10_000;

/** How far back to consider. Anything older has missed its moment. */
const LOOKBACK_SECONDS = 3600;

/**
 * Turns finished runs into notifications.
 *
 * The runner finishes runs, but notifications live in the API — it holds the
 * encryption key, the Apprise address and the delivery log. Rather than give
 * the runner a credential to call back with, the API simply watches for runs
 * that finished and have no delivery rows yet.
 *
 * That absence of delivery rows is also the idempotency key: a delivery row is
 * written before the send is attempted, so a restart mid-fan-out cannot cause
 * a second round of messages.
 */
@Injectable()
export class NotificationWatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationWatcher.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly notifications: NotificationsService,
    private readonly apprise: AppriseClient,
  ) {}

  onModuleInit(): void {
    if (!this.apprise.enabled) {
      this.logger.log('Notifications disabled (APPRISE_URL is not set)');
      return;
    }
    this.timer = setInterval(() => void this.tick(), POLL_INTERVAL_MS);
    this.logger.log('Watching for runs to notify about');
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    // Skip rather than queue if the previous pass is still going: a slow
    // Apprise should not cause passes to pile up on top of each other.
    if (this.running) return;
    this.running = true;

    try {
      const runs = await runNeedingNotification(this.pool, { lookbackSeconds: LOOKBACK_SECONDS });

      for (const run of runs) {
        const event = await this.classify(run);
        if (!event) continue;
        await this.notifications.notifyRun(run.id, event);
      }
    } catch (error) {
      this.logger.warn(`Notification pass failed: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }

  /**
   * Decide what kind of news this run is.
   *
   * Recovery is worth announcing precisely because somebody was told about the
   * failure: a channel that only ever reports bad news trains people to
   * distrust silence.
   */
  private async classify(run: {
    id: string;
    website_id: string;
    status: string;
    failed: number;
    errored: number;
  }): Promise<NotificationEvent | null> {
    if (run.status === 'failed') return 'run_error';
    if (run.failed + run.errored > 0) return 'run_failed';

    const [previous] = await runPreviousCompleted(this.pool, {
      websiteId: run.website_id,
      excludeRunId: run.id,
    });
    const wasBroken = previous ? previous.failed + previous.errored > 0 : false;
    return wasBroken ? 'run_recovered' : null;
  }
}
