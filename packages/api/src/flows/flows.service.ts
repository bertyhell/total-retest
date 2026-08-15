import { createHash } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  flowDeprecate,
  flowFindById,
  flowFindBySignatureHash,
  flowInsert,
  flowListByWebsite,
  flowSetStatus,
  flowUpdate,
  maybeOne,
  sessionFindById,
  sessionMarkTriaged,
  stepListBySession,
  type Pool,
} from '@total-retest/db';
import {
  buildFlowSignature,
  SessionStep,
  type Flow,
  type FlowStatus,
  type PromoteSessionRequest,
} from '@total-retest/shared';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class FlowsService {
  private readonly logger = new Logger(FlowsService.name);

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async list(websiteId: string): Promise<Flow[]> {
    const rows = await flowListByWebsite(this.pool, { websiteId });
    return rows.map(toFlow);
  }

  async findById(id: string): Promise<Flow> {
    const row = await flowFindById(this.pool, { id });
    if (!row) throw new NotFoundException(`No flow with id ${id}`);
    return toFlow(row);
  }

  /**
   * Turn a recorded session into a test.
   *
   * The signature is computed here rather than accepted from the caller: it is
   * what the duplicate guard keys on, so letting a client supply it would let a
   * client bypass the guard.
   */
  async promote(
    websiteId: string,
    input: PromoteSessionRequest,
    options: { status?: FlowStatus; aiGenerated?: boolean } = {},
  ): Promise<Flow> {
    const [session] = await sessionFindById(this.pool, { id: input.sessionId });
    if (!session || session.website_id !== websiteId) {
      throw new NotFoundException(`No session with id ${input.sessionId}`);
    }

    const steps = await this.stepsFor(input.sessionId, input.stepStart, input.stepEnd);
    if (steps.length === 0) {
      throw new ConflictException('That session has no steps to replay');
    }

    const signature = buildFlowSignature(steps);
    const signatureHash = createHash('sha256').update(signature).digest('hex');

    // Checked before inserting so the caller gets a useful message naming the
    // existing flow, rather than a raw unique-violation from the partial index
    // that also enforces this.
    const [existing] = await flowFindBySignatureHash(this.pool, { websiteId, signatureHash });
    if (existing) {
      throw new ConflictException(
        `This journey is already covered by the flow "${existing.name}". ` +
          'Deprecate that flow first if you want to replace it.',
      );
    }

    const row = await maybeOne(this.pool, (client) =>
      flowInsert(client, {
        websiteId,
        sessionId: input.sessionId,
        name: input.name ?? defaultName(signature),
        description: input.description ?? null,
        aiGenerated: options.aiGenerated ?? false,
        status: options.status ?? 'active',
        tags: input.tags ?? [],
        stepStart: input.stepStart ?? null,
        stepEnd: input.stepEnd ?? null,
        maskSelectors: [],
        signature,
        signatureHash,
      }),
    );
    if (!row) throw new Error('Flow insert returned no row');

    await maybeOne(this.pool, (client) => sessionMarkTriaged(client, { id: input.sessionId }));
    return toFlow({ ...row, deprecated_at: null, deprecated_by: null, deprecation_reason: null });
  }

  async update(
    id: string,
    input: { name: string; description?: string; tags?: string[]; maskSelectors?: string[] },
  ): Promise<Flow> {
    const existing = await this.findById(id);
    const row = await maybeOne(this.pool, (client) =>
      flowUpdate(
        client,
        {
          name: input.name,
          description: input.description ?? null,
          tags: input.tags ?? existing.tags,
          maskSelectors: input.maskSelectors ?? existing.maskSelectors,
        },
        { id },
      ),
    );
    if (!row) throw new NotFoundException(`No flow with id ${id}`);
    // Editing clears the ai_generated flag (the SQL does this), so the UI can
    // distinguish a model's wording from a human's.
    return this.findById(id);
  }

  /**
   * Enable or disable a flow.
   *
   * Refuses to touch a deprecated flow: deprecation is a statement that the
   * feature is gone, and quietly re-enabling it would resurrect a test that can
   * only fail. Bringing one back is a deliberate act, done by promoting a fresh
   * recording of whatever replaced it.
   */
  async setEnabled(id: string, enabled: boolean): Promise<Flow> {
    const row = await maybeOne(this.pool, (client) =>
      flowSetStatus(client, { status: enabled ? 'active' : 'disabled' }, { id }),
    );
    if (!row) {
      const existing = await flowFindById(this.pool, { id });
      if (existing?.status === 'deprecated') {
        throw new ConflictException(
          'This flow is deprecated. Record and promote a new session instead of re-enabling it.',
        );
      }
      throw new NotFoundException(`No flow with id ${id}`);
    }
    return this.findById(id);
  }

  /**
   * Retire a flow whose feature no longer exists.
   *
   * The third option on a failing result, alongside approve and reject. Approve
   * says "the new rendering is correct", reject says "this is a bug", and
   * deprecate says "this journey is gone and the flow can never pass again".
   *
   * Nothing is deleted. The flow, its history and its baselines stay visible —
   * it is simply excluded from every future run, so it can never alert again.
   */
  async deprecate(id: string, userId: string, reason?: string): Promise<Flow> {
    const row = await maybeOne(this.pool, (client) =>
      flowDeprecate(client, { deprecatedBy: userId, reason: reason ?? null }, { id }),
    );
    if (!row) throw new NotFoundException(`No flow with id ${id}`);

    this.logger.log(`Flow ${id} deprecated${reason ? `: ${reason}` : ''}`);
    return this.findById(id);
  }

  /** Load a flow's steps, honouring any trim recorded on it. */
  async stepsFor(sessionId: string, from?: number | null, to?: number | null): Promise<SessionStep[]> {
    const rows = await stepListBySession(this.pool, { sessionId });
    const start = from ?? 0;
    const end = to ?? Number.MAX_SAFE_INTEGER;

    return rows
      .filter((row) => row.seq >= start && row.seq < end)
      .map((row) =>
        SessionStep.parse({
          seq: row.seq,
          tsOffsetMs: row.ts_offset_ms,
          type: row.type,
          target: row.target ?? undefined,
          value: row.value ?? undefined,
          meta: row.meta ?? {},
        }),
      );
  }
}

/**
 * A readable name from a signature, for flows created without one.
 *
 * Only used when AI naming is unavailable — it is mechanical, but "nav /login →
 * type[email] → click[sign in]" still tells a human more than "Flow 7".
 */
function defaultName(signature: string): string {
  const trimmed = signature.split(' → ').slice(0, 4).join(' → ');
  return trimmed.length > 120 ? `${trimmed.slice(0, 117)}…` : trimmed || 'Untitled flow';
}

function toFlow(row: {
  id: string;
  website_id: string;
  session_id: string;
  name: string;
  description: string | null;
  ai_generated: boolean;
  status: string;
  tags: string[];
  step_start: number | null;
  step_end: number | null;
  mask_selectors: string[];
  signature: string;
  signature_hash: string;
  deprecated_at?: Date | null;
  deprecated_by?: string | null;
  deprecation_reason?: string | null;
  created_at: Date;
  updated_at: Date;
}): Flow {
  return {
    id: row.id,
    websiteId: row.website_id,
    sessionId: row.session_id,
    name: row.name,
    description: row.description,
    aiGenerated: row.ai_generated,
    status: row.status as FlowStatus,
    tags: row.tags ?? [],
    stepStart: row.step_start,
    stepEnd: row.step_end,
    maskSelectors: row.mask_selectors ?? [],
    signature: row.signature,
    signatureHash: row.signature_hash,
    deprecatedAt: row.deprecated_at?.toISOString() ?? null,
    deprecatedBy: row.deprecated_by ?? null,
    deprecationReason: row.deprecation_reason ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
