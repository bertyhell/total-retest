import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { UserRole } from '@total-retest/shared';
import { AuthService, type AuthenticatedPrincipal } from './auth.service';

/** Opt a route out of authentication. Used for login, health and ingest. */
export const PUBLIC_ROUTE = 'tr:public';
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_ROUTE, true);

/** Require a role on a route. */
export const REQUIRED_ROLE = 'tr:role';
export const RequireRole = (role: UserRole): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRED_ROLE, role);

declare module 'express' {
  interface Request {
    principal?: AuthenticatedPrincipal;
  }
}

/**
 * Authenticates every route that is not explicitly `@Public()`.
 *
 * Registered globally rather than per-controller so that adding a new endpoint
 * defaults to protected. Forgetting a decorator then produces a 401, which is
 * a safe failure; the opposite default would silently expose it.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing bearer credentials');
    }

    const principal = await this.auth.authenticate(header.slice('Bearer '.length).trim());
    request.principal = principal;

    const requiredRole = this.reflector.getAllAndOverride<UserRole>(REQUIRED_ROLE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredRole === 'admin' && principal.role !== 'admin') {
      throw new ForbiddenException('This action requires an admin account');
    }

    return true;
  }
}
