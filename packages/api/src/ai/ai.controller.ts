import { Controller, Get, Inject, Param, Post } from '@nestjs/common';
import { aiDecisionListBySession, type Pool } from '@total-retest/db';
import { PG_POOL } from '../db/db.module';
import { AppConfig } from '../config/app-config';
import { AiClient } from './ai-client';
import { TriageService } from './triage.service';

@Controller('api')
export class AiController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly triage: TriageService,
    private readonly ai: AiClient,
    private readonly config: AppConfig,
  ) {}

  /** Whether AI triage is configured, so the UI can explain its absence. */
  @Get('ai/status')
  status() {
    return {
      enabled: this.ai.enabled,
      model: this.ai.enabled ? this.config.ai.model : null,
      embedModel: this.ai.enabled ? this.config.ai.embedModel : null,
      similarityHigh: this.config.ai.similarityHigh,
      similarityLow: this.config.ai.similarityLow,
    };
  }

  /** Re-run triage for a session, e.g. after configuring a model. */
  @Post('sessions/:id/triage')
  async retriage(@Param('id') id: string) {
    return { outcome: await this.triage.triage(id) };
  }

  /** Every verdict recorded for a session, newest first. */
  @Get('sessions/:id/ai-decisions')
  async decisions(@Param('id') id: string) {
    const rows = await aiDecisionListBySession(this.pool, { sessionId: id });
    return rows.map((row) => ({
      id: row.id,
      outcome: row.outcome,
      topSimilarity: row.top_similarity,
      candidates: row.candidates,
      model: row.model,
      promptVersion: row.prompt_version,
      latencyMs: row.latency_ms,
      rawResponse: row.raw_response,
      error: row.error,
      createdAt: row.created_at.toISOString(),
    }));
  }
}
