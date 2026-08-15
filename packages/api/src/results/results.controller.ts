import { Body, Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ApproveRequest, RejectRequest } from '@total-retest/shared';
import { ZodPipe } from '../common/zod.pipe';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedPrincipal } from '../auth/auth.service';
import { ResultsService } from './results.service';

@Controller('api')
export class ResultsController {
  constructor(private readonly results: ResultsService) {}

  @Get('runs/:runId/results')
  listByRun(@Param('runId') runId: string) {
    return this.results.listByRun(runId);
  }

  @Get('results/:id')
  findOne(@Param('id') id: string) {
    return this.results.findById(id);
  }

  /** Mark the whole result as correct: every screenshot becomes the baseline. */
  @Post('results/:id/approve')
  approve(
    @Param('id') id: string,
    @CurrentUser() principal: AuthenticatedPrincipal,
    @Body(new ZodPipe(ApproveRequest)) body: ApproveRequest,
  ) {
    return this.results.approve(id, principal.userId, { note: body.note });
  }

  /**
   * Approve a single step.
   *
   * Useful when one change is intended and another is not: approving the
   * intended step leaves the result failing on the rest, rather than forcing an
   * all-or-nothing decision that would bury a real regression.
   */
  @Post('results/:id/steps/:stepIndex/approve')
  approveStep(
    @Param('id') id: string,
    @Param('stepIndex', ParseIntPipe) stepIndex: number,
    @CurrentUser() principal: AuthenticatedPrincipal,
    @Body(new ZodPipe(ApproveRequest)) body: ApproveRequest,
  ) {
    return this.results.approve(id, principal.userId, { stepIndex, note: body.note });
  }

  @Post('results/:id/reject')
  reject(
    @Param('id') id: string,
    @CurrentUser() principal: AuthenticatedPrincipal,
    @Body(new ZodPipe(RejectRequest)) body: RejectRequest,
  ) {
    return this.results.reject(id, principal.userId, body.note);
  }

  /** Every baseline this flow has had, so a change can be traced to a person. */
  @Get('flows/:flowId/baselines')
  history(@Param('flowId') flowId: string) {
    return this.results.history(flowId);
  }
}
