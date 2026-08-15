import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config/app-config';

/**
 * Delivery, via Apprise.
 *
 * Total Retest implements no notification transports of its own. Apprise runs
 * as a container, speaks Slack, SMTP, generic webhooks and ~120 other services,
 * and takes the destination as a URL — so adding Discord or Telegram support
 * here is a user typing a different URL, not us writing another sender.
 *
 * We keep the parts Apprise cannot: which website a channel belongs to, which
 * events it wants, and an audit trail of what was actually delivered.
 */
@Injectable()
export class AppriseClient {
  private readonly logger = new Logger(AppriseClient.name);

  constructor(private readonly config: AppConfig) {}

  get enabled(): boolean {
    return this.config.notificationsEnabled;
  }

  /**
   * Send one notification to one destination.
   *
   * Stateless mode: the destination URL travels with the request rather than
   * being stored in Apprise, so Total Retest stays the single source of truth
   * for routing and the Apprise container holds no state worth backing up.
   */
  async send(input: {
    url: string;
    title: string;
    body: string;
    type?: 'info' | 'success' | 'warning' | 'failure';
  }): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!this.config.appriseUrl) {
      return { ok: false, error: 'Notifications are disabled (APPRISE_URL is not set)' };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    try {
      const response = await fetch(`${this.config.appriseUrl}/notify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          urls: input.url,
          title: input.title,
          body: input.body,
          type: input.type ?? 'failure',
          format: 'markdown',
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        return {
          ok: false,
          // Apprise returns a readable explanation for a malformed URL, which
          // is exactly what the user needs to fix it.
          error: `Apprise returned ${response.status}: ${detail.slice(0, 300)}`,
        };
      }
      return { ok: true };
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'Apprise did not respond within 20s'
          : String(error);
      this.logger.warn(`Delivery failed: ${message}`);
      return { ok: false, error: message };
    } finally {
      clearTimeout(timeout);
    }
  }
}
