import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { PROJECT_KEY_HEADER } from '@total-retest/shared';
import { OriginAllowlistService } from '../websites/origin-allowlist.service';
import { resolveRequestOrigin } from './request-origin';

declare module 'express' {
  interface Request {
    /** Set by IngestGuard once the origin has been authorised. */
    ingestWebsiteId?: string;
  }
}

/**
 * The second whitelist layer, and the one that actually matters.
 *
 * CORS already stops a browser on an unlisted origin from reading our
 * responses, but CORS is enforced by the *browser*: curl ignores it, and so
 * does anything that is not a browser. This guard re-checks server-side, so an
 * unlisted origin cannot store a flow no matter what is making the request.
 *
 * It answers a single question — may this origin record against this project
 * key? — and returns an identical 403 for every way of failing it, so the
 * response cannot be used to enumerate valid project keys.
 */
@Injectable()
export class IngestGuard implements CanActivate {
  private readonly logger = new Logger(IngestGuard.name);

  constructor(private readonly allowlist: OriginAllowlistService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    // `sendBeacon` cannot set custom headers, so the unload path passes the key
    // as a query parameter. The key is public either way — the origin check is
    // what authorises the write, not possession of the key.
    const projectKey =
      (request.headers[PROJECT_KEY_HEADER] as string | undefined) ??
      (typeof request.query.key === 'string' ? request.query.key : undefined);

    // Not request.headers.origin: browsers omit it on same-origin requests.
    const origin = resolveRequestOrigin(request);

    if (!projectKey || !origin) {
      throw new ForbiddenException('Recording is not permitted from this origin');
    }

    const websiteId = await this.allowlist.resolve(projectKey, origin);
    if (!websiteId) {
      this.logger.warn(`Rejected ingest from ${origin} (project key ${projectKey.slice(0, 12)}…)`);
      throw new ForbiddenException('Recording is not permitted from this origin');
    }

    // Every downstream write is scoped to this id rather than to anything the
    // client supplied, so a caller cannot write into another website's data by
    // putting a different id in the body.
    request.ingestWebsiteId = websiteId;
    return true;
  }
}
