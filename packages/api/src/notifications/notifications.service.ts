import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  channelDelete,
  channelFindById,
  channelInsert,
  channelListByWebsite,
  channelListForEvent,
  channelUpdate,
  deliveryInsert,
  deliveryListByChannel,
  deliveryUpdate,
  maybeOne,
  resultListFailing,
  runFindById,
  websiteFindById,
  type Pool,
} from '@total-retest/db';
import {
  channelKindFromUrl,
  MAX_DELIVERY_ATTEMPTS,
  previewAppriseUrl,
  type CreateChannelRequest,
  type NotificationChannel,
  type NotificationEvent,
} from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';
import { AppConfig } from '../config/app-config';
import { decryptSecret, encryptSecret } from '../common/crypto';
import { AppriseClient } from './apprise.client';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly apprise: AppriseClient,
    private readonly config: AppConfig,
  ) {}

  async list(websiteId: string): Promise<NotificationChannel[]> {
    const rows = await channelListByWebsite(this.pool, { websiteId });
    return rows.map((row) => ({
      id: row.id,
      websiteId: row.website_id,
      name: row.name,
      kind: row.kind as NotificationChannel['kind'],
      // The real URL is never returned: it holds a Slack token or an SMTP
      // password, and the UI only needs enough to tell channels apart.
      urlPreview: row.url_preview,
      events: row.events as NotificationEvent[],
      minFailures: row.min_failures,
      enabled: row.enabled,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async create(input: CreateChannelRequest): Promise<NotificationChannel> {
    const row = await maybeOne(this.pool, (client) =>
      channelInsert(client, {
        websiteId: input.websiteId,
        name: input.name,
        kind: channelKindFromUrl(input.url),
        urlEncrypted: encryptSecret(input.url, this.config.encryptionKey),
        urlPreview: previewAppriseUrl(input.url),
        events: input.events,
        minFailures: input.minFailures,
        enabled: input.enabled,
      }),
    );
    if (!row) throw new Error('Channel insert returned no row');
    return {
      id: row.id,
      websiteId: row.website_id,
      name: row.name,
      kind: row.kind as NotificationChannel['kind'],
      urlPreview: row.url_preview,
      events: row.events as NotificationEvent[],
      minFailures: row.min_failures,
      enabled: row.enabled,
      createdAt: row.created_at.toISOString(),
    };
  }

  async update(id: string, input: Partial<CreateChannelRequest>): Promise<NotificationChannel> {
    const existing = await channelFindById(this.pool, { id });
    if (!existing) throw new NotFoundException(`No notification channel with id ${id}`);

    const url = input.url;
    const row = await maybeOne(this.pool, (client) =>
      channelUpdate(
        client,
        {
          name: input.name ?? existing.name,
          kind: url ? channelKindFromUrl(url) : existing.kind,
          urlEncrypted: url ? encryptSecret(url, this.config.encryptionKey) : existing.url_encrypted,
          urlPreview: url ? previewAppriseUrl(url) : existing.url_preview,
          events: input.events ?? (existing.events as NotificationEvent[]),
          minFailures: input.minFailures ?? existing.min_failures,
          enabled: input.enabled ?? existing.enabled,
        },
        { id },
      ),
    );
    if (!row) throw new NotFoundException(`No notification channel with id ${id}`);
    return {
      id: row.id,
      websiteId: row.website_id,
      name: row.name,
      kind: row.kind as NotificationChannel['kind'],
      urlPreview: row.url_preview,
      events: row.events as NotificationEvent[],
      minFailures: row.min_failures,
      enabled: row.enabled,
      createdAt: row.created_at.toISOString(),
    };
  }

  async remove(id: string): Promise<void> {
    const row = await maybeOne(this.pool, (client) => channelDelete(client, { id }));
    if (!row) throw new NotFoundException(`No notification channel with id ${id}`);
  }

  async history(channelId: string) {
    const rows = await deliveryListByChannel(this.pool, { channelId });
    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      event: row.event,
      status: row.status,
      attempts: row.attempts,
      error: row.error,
      createdAt: row.created_at.toISOString(),
      sentAt: row.sent_at?.toISOString() ?? null,
    }));
  }

  /**
   * Send a sample notification.
   *
   * Round-trips through Apprise rather than only validating the URL locally,
   * so a typo'd Slack token or an unreachable SMTP host surfaces here — when
   * somebody is looking at the screen — rather than silently at 3am when a
   * real failure needed to reach them.
   */
  async sendTest(channelId: string): Promise<{ ok: boolean; error?: string }> {
    const channel = await channelFindById(this.pool, { id: channelId });
    if (!channel) throw new NotFoundException(`No notification channel with id ${channelId}`);

    const url = decryptSecret(channel.url_encrypted, this.config.encryptionKey);
    const result = await this.apprise.send({
      url,
      title: 'Total Retest — test notification',
      body:
        `This is a test from the **${channel.name}** channel.\n\n` +
        `If you can read this, failing runs will reach you here.\n\n` +
        `[Open Total Retest](${this.config.publicWebUrl})`,
      type: 'info',
    });

    await maybeOne(this.pool, (client) =>
      deliveryInsert(client, {
        channelId,
        runId: null,
        event: 'run_failed',
        status: result.ok ? 'sent' : 'failed',
        attempts: 1,
        error: result.ok ? null : result.error,
      }),
    );

    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  /**
   * Notify every channel that wants to hear about this run.
   *
   * Each delivery gets its own row before the attempt, so a crash mid-fan-out
   * cannot leave a channel silently unnotified with no trace of why.
   */
  async notifyRun(runId: string, event: NotificationEvent): Promise<void> {
    if (!this.apprise.enabled) return;

    const run = await runFindById(this.pool, { id: runId });
    if (!run) return;

    const channels = await channelListForEvent(this.pool, {
      websiteId: run.website_id,
      event,
    });
    if (channels.length === 0) return;

    const [website] = await websiteFindById(this.pool, { id: run.website_id });
    const failing = await resultListFailing(this.pool, { runId });

    for (const channel of channels) {
      // A single flaky flow may not be worth waking anyone; the threshold is
      // per channel so a noisy Slack room and a quiet email list can differ.
      if (event === 'run_failed' && run.failed + run.errored < channel.min_failures) continue;

      const delivery = await maybeOne(this.pool, (client) =>
        deliveryInsert(client, {
          channelId: channel.id,
          runId,
          event,
          status: 'pending',
          attempts: 0,
          error: null,
        }),
      );

      const url = decryptSecret(channel.url_encrypted, this.config.encryptionKey);
      const message = this.compose({
        event,
        websiteName: website?.name ?? 'a website',
        targetUrl: run.target_url,
        commitSha: run.commit_sha,
        passed: run.passed,
        failed: run.failed,
        errored: run.errored,
        runId,
        failing: failing.map((row) => ({ name: row.flow_name, id: row.id })),
      });

      let lastError = '';
      for (let attempt = 1; attempt <= MAX_DELIVERY_ATTEMPTS; attempt += 1) {
        const result = await this.apprise.send({ url, ...message });
        if (result.ok) {
          if (delivery) {
            await maybeOne(this.pool, (client) =>
              deliveryUpdate(client, {
                status: 'sent',
                attempts: attempt,
                error: null,
                id: delivery.id,
              }),
            );
          }
          lastError = '';
          break;
        }
        lastError = result.error;
        // Exponential backoff: a restarting Apprise container or a rate-limited
        // Slack webhook usually recovers within a few seconds.
        if (attempt < MAX_DELIVERY_ATTEMPTS) await sleep(1000 * 2 ** (attempt - 1));
      }

      if (lastError && delivery) {
        await maybeOne(this.pool, (client) =>
          deliveryUpdate(client, {
            status: 'failed',
            attempts: MAX_DELIVERY_ATTEMPTS,
            error: lastError,
            id: delivery.id,
          }),
        );
        this.logger.warn(`Delivery to channel ${channel.name} failed: ${lastError}`);
      }
    }
  }

  private compose(input: {
    event: NotificationEvent;
    websiteName: string;
    targetUrl: string;
    commitSha: string | null;
    passed: number;
    failed: number;
    errored: number;
    runId: string;
    failing: { name: string; id: string }[];
  }): { title: string; body: string; type: 'success' | 'failure' } {
    const link = `${this.config.publicWebUrl}/runs/${input.runId}`;

    if (input.event === 'run_recovered') {
      return {
        title: `✅ ${input.websiteName} is passing again`,
        body:
          `All ${input.passed} flows passed against ${input.targetUrl}.\n\n` +
          `[View the run](${link})`,
        type: 'success',
      };
    }

    const broken = input.failed + input.errored;
    const list = input.failing
      .slice(0, 10)
      .map((flow) => `- ${flow.name} — [review](${this.config.publicWebUrl}/results/${flow.id})`)
      .join('\n');
    const more =
      input.failing.length > 10 ? `\n…and ${input.failing.length - 10} more.` : '';

    return {
      title: `❌ ${broken} flow${broken === 1 ? '' : 's'} failing on ${input.websiteName}`,
      body:
        `**${input.passed} passed · ${input.failed} failed · ${input.errored} errored**\n` +
        `Target: ${input.targetUrl}` +
        (input.commitSha ? `\nCommit: \`${input.commitSha.slice(0, 8)}\`` : '') +
        `\n\n${list}${more}\n\n[View the run](${link})`,
      type: 'failure',
    };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
