import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { WebsiteSettings, type AllowedOrigin } from '@total-retest/shared';
import { ZodPipe } from '../common/zod.pipe';
import { RequireRole } from '../auth/auth.guard';
import { WebsitesService, type WebsiteView } from './websites.service';

const CreateWebsiteRequest = z.object({
  name: z.string().min(1).max(255),
  baseUrl: z.string().url().max(2048),
  settings: WebsiteSettings.partial().optional(),
});
type CreateWebsiteRequest = z.infer<typeof CreateWebsiteRequest>;

const UpdateWebsiteRequest = CreateWebsiteRequest;
type UpdateWebsiteRequest = z.infer<typeof UpdateWebsiteRequest>;

const AddOriginRequest = z.object({
  origin: z.string().min(1).max(512),
});
type AddOriginRequest = z.infer<typeof AddOriginRequest>;

const SetOriginEnabledRequest = z.object({ enabled: z.boolean() });
type SetOriginEnabledRequest = z.infer<typeof SetOriginEnabledRequest>;

@Controller('api/websites')
export class WebsitesController {
  constructor(private readonly websites: WebsitesService) {}

  @Get()
  list(): Promise<WebsiteView[]> {
    return this.websites.list();
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<WebsiteView> {
    return this.websites.findById(id);
  }

  @RequireRole('admin')
  @Post()
  create(@Body(new ZodPipe(CreateWebsiteRequest)) body: CreateWebsiteRequest) {
    return this.websites.create(body);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(UpdateWebsiteRequest)) body: UpdateWebsiteRequest,
  ) {
    return this.websites.update(id, body);
  }

  @RequireRole('admin')
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string): Promise<void> {
    return this.websites.remove(id);
  }

  // ── Whitelist ────────────────────────────────────────────────────────────

  @Get(':id/origins')
  listOrigins(@Param('id') id: string): Promise<AllowedOrigin[]> {
    return this.websites.listOrigins(id);
  }

  @Post(':id/origins')
  addOrigin(
    @Param('id') id: string,
    @Body(new ZodPipe(AddOriginRequest)) body: AddOriginRequest,
  ): Promise<AllowedOrigin> {
    return this.websites.addOrigin(id, body.origin);
  }

  @Patch(':id/origins/:originId')
  setOriginEnabled(
    @Param('originId') originId: string,
    @Body(new ZodPipe(SetOriginEnabledRequest)) body: SetOriginEnabledRequest,
  ): Promise<AllowedOrigin> {
    return this.websites.setOriginEnabled(originId, body.enabled);
  }

  @Delete(':id/origins/:originId')
  @HttpCode(204)
  removeOrigin(@Param('originId') originId: string): Promise<void> {
    return this.websites.removeOrigin(originId);
  }

  /** Answers "would this origin actually be allowed to record?" for the UI. */
  @Post(':id/origins/test')
  @HttpCode(200)
  testOrigin(
    @Param('id') id: string,
    @Body(new ZodPipe(AddOriginRequest)) body: AddOriginRequest,
  ) {
    return this.websites.testOrigin(id, body.origin);
  }
}
