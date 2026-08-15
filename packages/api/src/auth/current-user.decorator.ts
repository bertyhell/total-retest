import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedPrincipal } from './auth.service';

/**
 * The authenticated caller.
 *
 * Throws rather than returning undefined: reaching a handler without a
 * principal means the route escaped AuthGuard, and attributing an approval to
 * "unknown" would quietly corrupt the audit trail that baselines depend on.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedPrincipal => {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.principal) {
      throw new UnauthorizedException('No authenticated principal on this request');
    }
    return request.principal;
  },
);
