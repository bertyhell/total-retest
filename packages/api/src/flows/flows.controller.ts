import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { DeprecateFlowRequest, PromoteSessionRequest, type Flow } from '@total-retest/shared';
import { ZodPipe } from '../common/zod.pipe';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedPrincipal } from '../auth/auth.service';
import { FlowsService } from './flows.service';

const UpdateFlowRequest = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string().max(64)).max(50).optional(),
  maskSelectors: z.array(z.string().max(512)).max(200).optional(),
});
type UpdateFlowRequest = z.infer<typeof UpdateFlowRequest>;

const SetEnabledRequest = z.object({ enabled: z.boolean() });
type SetEnabledRequest = z.infer<typeof SetEnabledRequest>;

@Controller('api')
export class FlowsController {
  constructor(private readonly flows: FlowsService) {}

  @Get('websites/:websiteId/flows')
  list(@Param('websiteId') websiteId: string): Promise<Flow[]> {
    return this.flows.list(websiteId);
  }

  @Post('websites/:websiteId/flows')
  promote(
    @Param('websiteId') websiteId: string,
    @Body(new ZodPipe(PromoteSessionRequest)) body: PromoteSessionRequest,
  ): Promise<Flow> {
    return this.flows.promote(websiteId, body);
  }

  @Get('flows/:id')
  findOne(@Param('id') id: string): Promise<Flow> {
    return this.flows.findById(id);
  }

  @Patch('flows/:id')
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(UpdateFlowRequest)) body: UpdateFlowRequest,
  ): Promise<Flow> {
    return this.flows.update(id, body);
  }

  @Patch('flows/:id/enabled')
  setEnabled(
    @Param('id') id: string,
    @Body(new ZodPipe(SetEnabledRequest)) body: SetEnabledRequest,
  ): Promise<Flow> {
    return this.flows.setEnabled(id, body.enabled);
  }

  /**
   * Retire a flow whose feature no longer exists.
   *
   * The third answer to a failing test, next to approve and reject: not "this
   * is correct now" and not "this is a bug", but "this journey is gone".
   */
  @Post('flows/:id/deprecate')
  deprecate(
    @Param('id') id: string,
    @CurrentUser() principal: AuthenticatedPrincipal,
    @Body(new ZodPipe(DeprecateFlowRequest)) body: DeprecateFlowRequest,
  ): Promise<Flow> {
    return this.flows.deprecate(id, principal.userId, body.reason);
  }

  /** The steps a flow will replay, for the timeline view. */
  @Get('flows/:id/steps')
  async steps(@Param('id') id: string) {
    const flow = await this.flows.findById(id);
    return this.flows.stepsFor(flow.sessionId, flow.stepStart, flow.stepEnd);
  }
}
