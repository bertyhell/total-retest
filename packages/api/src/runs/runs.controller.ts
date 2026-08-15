import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CreateRunRequest } from '@total-retest/shared';
import { ZodPipe } from '../common/zod.pipe';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedPrincipal } from '../auth/auth.service';
import { RunsService } from './runs.service';

@Controller('api')
export class RunsController {
  constructor(private readonly runs: RunsService) {}

  @Get('websites/:websiteId/runs')
  listByWebsite(@Param('websiteId') websiteId: string) {
    return this.runs.listByWebsite(websiteId);
  }

  /**
   * Queue a run.
   *
   * `trigger` is derived from how the caller authenticated rather than taken
   * from the body: a CI job using an API token is recorded as `api` and a
   * person clicking the button as `manual`, without either being able to
   * misreport itself.
   */
  @Post('runs')
  create(
    @CurrentUser() principal: AuthenticatedPrincipal,
    @Body(new ZodPipe(CreateRunRequest)) body: CreateRunRequest,
  ) {
    return this.runs.create(body, principal.viaApiToken ? 'api' : 'manual', principal.userId);
  }

  @Get('runs/:id')
  findOne(@Param('id') id: string) {
    return this.runs.findById(id);
  }

  @Post('runs/:id/cancel')
  cancel(@Param('id') id: string) {
    return this.runs.cancel(id);
  }
}
