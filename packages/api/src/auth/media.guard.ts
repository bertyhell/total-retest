import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service';

/** Name of the read-only session cookie. */
export const SESSION_COOKIE = 'tr_session';

/**
 * Authentication for URLs the browser loads directly.
 *
 * A screenshot is rendered with `<img src="/api/screenshots/…">`, and an
 * `<img>` cannot carry an `Authorization` header — so the normal guard would
 * 401 every image in the diff viewer. Fetching each one through JS into a blob
 * URL would work, but it throws away HTTP caching, which matters here: the
 * viewer loads three images per step and re-requests them as the user switches
 * modes.
 *
 * So this guard also accepts a session cookie, set alongside the bearer token
 * at login. It is deliberately used *only* on media routes rather than
 * globally:
 *
 *  - the cookie is `SameSite=Lax`, so it is never attached to a cross-site
 *    `fetch` or XHR, only to top-level navigations — an attacker's page cannot
 *    read a response with it; and
 *  - the routes it protects are read-only, so there is no state-changing
 *    request for it to enable. Every mutation still requires the bearer token.
 */
@Injectable()
export class MediaAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    const header = request.headers.authorization;
    const credential = header?.startsWith('Bearer ')
      ? header.slice('Bearer '.length).trim()
      : readCookie(request.headers.cookie, SESSION_COOKIE);

    if (!credential) throw new UnauthorizedException('Not signed in');

    request.principal = await this.auth.authenticate(credential);
    return true;
  }
}

/**
 * Read one cookie from a Cookie header.
 *
 * Hand-parsed rather than adding cookie-parser: this is the only place in the
 * API that reads a cookie at all.
 */
function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator === -1) continue;
    if (pair.slice(0, separator).trim() === name) {
      return decodeURIComponent(pair.slice(separator + 1).trim());
    }
  }
  return undefined;
}
