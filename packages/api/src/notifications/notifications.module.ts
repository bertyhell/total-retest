import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationWatcher } from './notification-watcher.service';
import { AppriseClient } from './apprise.client';

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationWatcher, AppriseClient],
  exports: [NotificationsService],
})
export class NotificationsModule {}
