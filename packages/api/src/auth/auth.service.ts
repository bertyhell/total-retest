import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import {
  tokenFindByHash,
  tokenInsert,
  tokenTouch,
  userFindByEmail,
  userFindById,
  userInsert,
  userUpdatePassword,
  userCount,
  maybeOne,
  type Pool,
} from '@total-retest/db';
import type { JwtPayload, LoginResponse, User, UserRole } from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';
import { AppConfig } from '../config/app-config';
import { generateApiToken, hashApiToken } from '../common/crypto';

/** Work factor for password hashing. 12 is ~250ms on current hardware. */
const BCRYPT_ROUNDS = 12;

export interface AuthenticatedPrincipal {
  userId: string;
  email: string;
  role: UserRole;
  /** True when the caller authenticated with an API token rather than a login. */
  viaApiToken: boolean;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  /**
   * Create the admin account from env on first boot.
   *
   * Only ever runs when the users table is empty, so changing ADMIN_PASSWORD
   * later does nothing — the password is managed in the dashboard from then on,
   * and silently resetting it on every restart would be a nasty surprise.
   */
  async seedAdminIfEmpty(): Promise<void> {
    const counts = await userCount(this.pool);
    if ((counts?.total ?? 0) > 0) return;

    if (!this.config.adminEmail || !this.config.adminPassword) {
      this.logger.warn(
        'No users exist and ADMIN_EMAIL/ADMIN_PASSWORD are not set — nobody can log in. ' +
          'Set them and restart.',
      );
      return;
    }

    const passwordHash = await bcrypt.hash(this.config.adminPassword, BCRYPT_ROUNDS);
    await maybeOne(this.pool, (client) =>
      userInsert(client, {
        email: this.config.adminEmail!,
        passwordHash,
        name: 'Admin',
        role: 'admin',
      }),
    );
    this.logger.log(`Seeded initial admin account: ${this.config.adminEmail}`);
  }

  async login(email: string, password: string): Promise<LoginResponse> {
    const [row] = await userFindByEmail(this.pool, { email });

    // Hash against a dummy even when the user is missing, so response timing
    // doesn't reveal which addresses have accounts.
    const hash = row?.password_hash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidin';
    const valid = await bcrypt.compare(password, hash);

    // One message for both "no such account" and "wrong password", so the
    // response cannot be used to discover which email addresses have accounts.
    // The constant-time behaviour above exists for the same reason and would be
    // pointless if the wording gave the answer away.
    if (!row || !valid) {
      throw new UnauthorizedException('The password you entered is incorrect');
    }

    const user: User = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role as UserRole,
      createdAt: toIso(row.created_at),
    };
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role };

    return { token: await this.jwt.signAsync(payload), user };
  }

  async findUser(id: string): Promise<User | null> {
    const row = await userFindById(this.pool, { id });
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role as UserRole,
      createdAt: toIso(row.created_at),
    };
  }

  async changePassword(userId: string, current: string, next: string): Promise<void> {
    const row = await userFindById(this.pool, { id: userId });
    if (!row || !(await bcrypt.compare(current, row.password_hash))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    const passwordHash = await bcrypt.hash(next, BCRYPT_ROUNDS);
    await maybeOne(this.pool, (client) =>
      userUpdatePassword(client, { passwordHash }, { id: userId }),
    );
  }

  async createUser(input: {
    email: string;
    password: string;
    name?: string;
    role: UserRole;
  }): Promise<User> {
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const row = await maybeOne(this.pool, (client) =>
      userInsert(client, {
        email: input.email,
        passwordHash,
        name: input.name ?? null,
        role: input.role,
      }),
    );
    if (!row) throw new Error('User insert returned no row');
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role as UserRole,
      createdAt: toIso(row.created_at),
    };
  }

  async issueApiToken(
    userId: string,
    label: string,
    expiresInDays?: number,
  ): Promise<{ plaintext: string; id: string; prefix: string; expiresAt: Date | null }> {
    const { plaintext, prefix, hash } = generateApiToken();
    const expiresAt =
      expiresInDays === undefined
        ? null
        : new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

    const row = await maybeOne(this.pool, (client) =>
      tokenInsert(client, { userId, label, prefix, tokenHash: hash, expiresAt }),
    );
    if (!row) throw new Error('Token insert returned no row');
    return { plaintext, id: row.id, prefix: row.prefix, expiresAt: row.expires_at };
  }

  /** Resolve a bearer credential, which may be either a JWT or an API token. */
  async authenticate(bearer: string): Promise<AuthenticatedPrincipal> {
    // API tokens carry a recognisable prefix, so we can route without guessing.
    if (bearer.startsWith('trt_')) return this.authenticateApiToken(bearer);

    try {
      const payload = await this.jwt.verifyAsync<JwtPayload>(bearer);
      return { userId: payload.sub, email: payload.email, role: payload.role, viaApiToken: false };
    } catch {
      throw new UnauthorizedException('Invalid or expired session');
    }
  }

  private async authenticateApiToken(plaintext: string): Promise<AuthenticatedPrincipal> {
    const [row] = await tokenFindByHash(this.pool, { tokenHash: hashApiToken(plaintext) });
    if (!row) throw new UnauthorizedException('Unknown API token');
    if (row.expires_at && row.expires_at.getTime() < Date.now()) {
      throw new UnauthorizedException('API token has expired');
    }

    // Best-effort: a failed timestamp update must not fail the request.
    void maybeOne(this.pool, (client) => tokenTouch(client, { id: row.id })).catch(
      () => undefined,
    );

    return {
      userId: row.user_id,
      email: row.email,
      role: row.role as UserRole,
      viaApiToken: true,
    };
  }
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
