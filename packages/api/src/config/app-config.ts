import { Injectable } from '@nestjs/common';

/**
 * Application configuration, validated once at boot.
 *
 * Deliberately fails fast: a missing JWT secret or a malformed encryption key
 * should stop the process at startup, not surface as a confusing 500 the first
 * time someone logs in or saves a notification channel.
 */
@Injectable()
export class AppConfig {
  readonly port: number;
  readonly jwtSecret: string;
  readonly jwtExpiresIn: string;
  readonly encryptionKey: Buffer;
  readonly screenshotDir: string;
  readonly screenshotRetentionDays: number;
  readonly publicApiUrl: string;
  readonly publicWebUrl: string;
  readonly appriseUrl: string | null;
  readonly adminEmail: string | null;
  readonly adminPassword: string | null;
  readonly ai: AiConfig;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.port = Number(env.API_PORT ?? 3000);

    this.jwtSecret = required(env, 'JWT_SECRET');
    this.jwtExpiresIn = env.JWT_EXPIRES_IN ?? '7d';

    const encryptionKey = required(env, 'ENCRYPTION_KEY');
    if (!/^[0-9a-fA-F]{64}$/.test(encryptionKey)) {
      throw new Error(
        'ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes). Generate one with: openssl rand -hex 32',
      );
    }
    this.encryptionKey = Buffer.from(encryptionKey, 'hex');

    this.screenshotDir = env.SCREENSHOT_DIR ?? '/data/screenshots';
    this.screenshotRetentionDays = Number(env.SCREENSHOT_RETENTION_DAYS ?? 30);

    this.publicApiUrl = stripTrailingSlash(env.PUBLIC_API_URL ?? 'http://localhost:3000');
    this.publicWebUrl = stripTrailingSlash(env.PUBLIC_WEB_URL ?? 'http://localhost:4040');

    // Blank means "no notifications", which is a valid configuration.
    this.appriseUrl = env.APPRISE_URL?.trim() ? stripTrailingSlash(env.APPRISE_URL.trim()) : null;

    this.adminEmail = env.ADMIN_EMAIL?.trim() || null;
    this.adminPassword = env.ADMIN_PASSWORD || null;

    this.ai = {
      // Blank means "no AI", which is also valid: flow promotion stays manual.
      baseUrl: env.AI_BASE_URL?.trim() ? stripTrailingSlash(env.AI_BASE_URL.trim()) : null,
      apiKey: env.AI_API_KEY?.trim() || null,
      model: env.AI_MODEL?.trim() || 'gemma4:12b-it-qat',
      embedModel: env.AI_EMBED_MODEL?.trim() || 'embeddinggemma:300m',
      similarityHigh: Number(env.AI_SIM_HIGH ?? 0.95),
      similarityLow: Number(env.AI_SIM_LOW ?? 0.8),
    };

    if (this.ai.similarityLow >= this.ai.similarityHigh) {
      throw new Error(
        `AI_SIM_LOW (${this.ai.similarityLow}) must be below AI_SIM_HIGH (${this.ai.similarityHigh}); ` +
          'the band between them is what gets escalated to the model.',
      );
    }
  }

  get notificationsEnabled(): boolean {
    return this.appriseUrl !== null;
  }

  get aiEnabled(): boolean {
    return this.ai.baseUrl !== null;
  }
}

export interface AiConfig {
  baseUrl: string | null;
  apiKey: string | null;
  model: string;
  embedModel: string;
  similarityHigh: number;
  similarityLow: number;
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (!value) {
    throw new Error(`${key} is not set. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

function stripTrailingSlash(value: string): string {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}
