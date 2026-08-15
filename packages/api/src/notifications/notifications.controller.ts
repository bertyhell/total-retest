import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { CreateChannelRequest, UpdateChannelRequest, type NotificationChannel } from '@total-retest/shared';
import { ZodPipe } from '../common/zod.pipe';
import { NotificationsService } from './notifications.service';

@Controller('api')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('websites/:websiteId/notification-channels')
  list(@Param('websiteId') websiteId: string): Promise<NotificationChannel[]> {
    return this.notifications.list(websiteId);
  }

  @Post('websites/:websiteId/notification-channels')
  create(
    @Param('websiteId') websiteId: string,
    @Body(new ZodPipe(CreateChannelRequest)) body: CreateChannelRequest,
  ): Promise<NotificationChannel> {
    // The path wins over the body, so a channel cannot be attached to a
    // different website than the one being administered.
    return this.notifications.create({ ...body, websiteId });
  }

  @Patch('notification-channels/:id')
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(UpdateChannelRequest)) body: UpdateChannelRequest,
  ): Promise<NotificationChannel> {
    return this.notifications.update(id, body);
  }

  @Delete('notification-channels/:id')
  @HttpCode(204)
  remove(@Param('id') id: string): Promise<void> {
    return this.notifications.remove(id);
  }

  /** Prove the URL works now, rather than discovering it does not at 3am. */
  @Post('notification-channels/:id/test')
  @HttpCode(200)
  test(@Param('id') id: string) {
    return this.notifications.sendTest(id);
  }

  @Get('notification-channels/:id/deliveries')
  history(@Param('id') id: string) {
    return this.notifications.history(id);
  }
}
