import { z } from 'zod';

export const UserRole = z.enum(['admin', 'member']);
export type UserRole = z.infer<typeof UserRole>;

export const User = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().max(255).nullable(),
  role: UserRole,
  createdAt: z.string(),
});
export type User = z.infer<typeof User>;

export const LoginRequest = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(255),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export const LoginResponse = z.object({
  token: z.string(),
  user: User,
});
export type LoginResponse = z.infer<typeof LoginResponse>;

export const CreateUserRequest = z.object({
  email: z.string().email(),
  password: z.string().min(12).max(255),
  name: z.string().max(255).optional(),
  role: UserRole.default('member'),
});
export type CreateUserRequest = z.infer<typeof CreateUserRequest>;

export const ChangePasswordRequest = z.object({
  currentPassword: z.string().min(1).max(255),
  newPassword: z.string().min(12).max(255),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

/**
 * Machine credential for CI-triggered runs. The plaintext is shown exactly
 * once at creation; only a hash is stored.
 */
export const ApiToken = z.object({
  id: z.string().uuid(),
  label: z.string().max(255),
  /** First few characters, so the UI can tell two tokens apart. */
  prefix: z.string().max(16),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ApiToken = z.infer<typeof ApiToken>;

export const CreateApiTokenRequest = z.object({
  label: z.string().min(1).max(255),
  expiresInDays: z.number().int().positive().max(3650).optional(),
});
export type CreateApiTokenRequest = z.infer<typeof CreateApiTokenRequest>;

export const CreateApiTokenResponse = z.object({
  token: ApiToken,
  /** Shown once, never retrievable again. */
  plaintext: z.string(),
});
export type CreateApiTokenResponse = z.infer<typeof CreateApiTokenResponse>;

/** JWT payload. Kept minimal — everything else is looked up per request. */
export const JwtPayload = z.object({
  sub: z.string().uuid(),
  email: z.string().email(),
  role: UserRole,
});
export type JwtPayload = z.infer<typeof JwtPayload>;
