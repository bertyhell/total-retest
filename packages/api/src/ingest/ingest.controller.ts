import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  EndSessionRequest,
  IngestEventsRequest,
  IngestRrwebRequest,
  StartSessionRequest,
  type IngestAck,
  type IngestConfigResponse,
  type StartSessionResponse,
} from '@total-retest/shared';
import { ZodPipe } from '../common/zod.pipe';
import { Public } from '../auth/auth.guard';
import { IngestGuard } from './ingest.guard';
import { IngestService } from './ingest.service';
import { resolveRequestOrigin } from './request-origin';

/**
 * The recorder's endpoints.
 *
 * `@Public()` opts out of AuthGuard — a browser on a customer's website has no
 * user session and never will. Authorisation here is the origin whitelist,
 * applied by IngestGuard, not a bearer token.
 */
@Public()
@Controller('api/ingest')
export class IngestController {
  constructor(private readonly ingest: IngestService) {}

  /**
   * Handshake. Not behind IngestGuard, because its whole job is to *tell* the
   * recorder whether this origin is allowed — a 403 here would be
   * indistinguishable from the API being down, and the recorder would have no
   * way to report why it went quiet.
   */
  @Get('config')
  config(@Query('key') key: string, @Req() request: Request): Promise<IngestConfigResponse> {
    if (!key) throw new BadRequestException('Missing project key');
    return this.ingest.config_(key, resolveRequestOrigin(request));
  }

  @UseGuards(IngestGuard)
  @Post('session')
  startSession(
    @Req() request: Request,
    @Body(new ZodPipe(StartSessionRequest)) body: StartSessionRequest,
  ): Promise<StartSessionResponse> {
    return this.ingest.startSession(request.ingestWebsiteId!, body, request.ip);
  }

  @UseGuards(IngestGuard)
  @Post('events')
  @HttpCode(200)
  async ingestEvents(
    @Req() request: Request,
    @Body(new ZodPipe(IngestEventsRequest)) body: IngestEventsRequest,
  ): Promise<IngestAck> {
    const stored = await this.ingest.ingestEvents(request.ingestWebsiteId!, body);
    return { ok: true, stored };
  }

  @UseGuards(IngestGuard)
  @Post('rrweb')
  @HttpCode(200)
  async ingestRrweb(
    @Req() request: Request,
    @Body(new ZodPipe(IngestRrwebRequest)) body: IngestRrwebRequest,
  ): Promise<IngestAck> {
    const stored = await this.ingest.ingestRrweb(request.ingestWebsiteId!, body);
    return { ok: true, stored };
  }

  @UseGuards(IngestGuard)
  @Post('end')
  @HttpCode(200)
  async endSession(
    @Req() request: Request,
    @Body(new ZodPipe(EndSessionRequest)) body: EndSessionRequest,
  ): Promise<IngestAck> {
    await this.ingest.endSession(request.ingestWebsiteId!, body);
    return { ok: true, stored: 0 };
  }
}
