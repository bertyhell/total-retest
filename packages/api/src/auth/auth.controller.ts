import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  ChangePasswordRequest,
  CreateApiTokenRequest,
  CreateUserRequest,
  LoginRequest,
  type LoginResponse,
  type User,
} from '@total-retest/shared';
import { maybeOne, tokenDelete, tokenList, userList, type Pool } from '@total-retest/db';
import { ZodPipe } from '../common/zod.pipe';
import { PG_POOL } from '../db/db.module';
import { AuthService, type AuthenticatedPrincipal } from './auth.service';
import { Public, RequireRole } from './auth.guard';
import { SESSION_COOKIE } from './media.guard';
import { CurrentUser } from './current-user.decorator';

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(PG_POOL) private readonly pool: Pool,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(LoginRequest)) body: LoginRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const result = await this.auth.login(body.email, body.password);

    // The same token, additionally as a cookie, so that <img> tags pointing at
    // /api/screenshots can authenticate — they cannot send a header. SameSite
    // Lax keeps it off cross-site fetch/XHR, and only read-only media routes
    // accept it.
    response.cookie(SESSION_COOKIE, result.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: response.req.secure,
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return result;
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) response: Response): void {
    response.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  @Get('me')
  async me(@CurrentUser() principal: AuthenticatedPrincipal): Promise<User> {
    const user = await this.auth.findUser(principal.userId);
    if (!user) throw new Error('Authenticated principal has no user row');
    return user;
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(
    @CurrentUser() principal: AuthenticatedPrincipal,
    @Body(new ZodPipe(ChangePasswordRequest)) body: ChangePasswordRequest,
  ): Promise<void> {
    await this.auth.changePassword(principal.userId, body.currentPassword, body.newPassword);
  }

  @RequireRole('admin')
  @Get('users')
  async listUsers(): Promise<User[]> {
    const rows = await userList(this.pool);
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role as User['role'],
      createdAt: row.created_at.toISOString(),
    }));
  }

  @RequireRole('admin')
  @Post('users')
  createUser(@Body(new ZodPipe(CreateUserRequest)) body: CreateUserRequest): Promise<User> {
    return this.auth.createUser(body);
  }

  @Get('tokens')
  async listTokens(@CurrentUser() principal: AuthenticatedPrincipal) {
    const rows = await tokenList(this.pool, { userId: principal.userId });
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      prefix: row.prefix,
      lastUsedAt: row.last_used_at?.toISOString() ?? null,
      expiresAt: row.expires_at?.toISOString() ?? null,
      createdAt: row.created_at.toISOString(),
    }));
  }

  /**
   * Issue an API token for CI-triggered runs.
   *
   * The plaintext is returned exactly once here and never stored — only its
   * SHA-256 is. If it is lost, the token has to be replaced.
   */
  @Post('tokens')
  async createToken(
    @CurrentUser() principal: AuthenticatedPrincipal,
    @Body(new ZodPipe(CreateApiTokenRequest)) body: CreateApiTokenRequest,
  ) {
    const issued = await this.auth.issueApiToken(
      principal.userId,
      body.label,
      body.expiresInDays,
    );
    return {
      plaintext: issued.plaintext,
      token: {
        id: issued.id,
        label: body.label,
        prefix: issued.prefix,
        lastUsedAt: null,
        expiresAt: issued.expiresAt?.toISOString() ?? null,
        createdAt: new Date().toISOString(),
      },
    };
  }

  @Delete('tokens/:id')
  @HttpCode(204)
  async deleteToken(
    @CurrentUser() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
  ): Promise<void> {
    await maybeOne(this.pool, (client) =>
      tokenDelete(client, { id, userId: principal.userId }),
    );
  }
}
