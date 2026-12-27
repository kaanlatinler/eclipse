import { Body, Controller, Get, HttpCode, HttpStatus, Put, Query } from '@nestjs/common';
import {
  changeNotificationSettingSchema,
  type notificationPageSchema,
  notificationQuerySchema,
  type NotificationSetting,
  readNotificationsSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { NotificationsService } from './notifications.service.js';

@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  list(
    @CurrentAuth() { userId }: Auth,
    @Query({ schema: notificationQuerySchema })
    { before }: z.output<typeof notificationQuerySchema>,
  ): Promise<z.output<typeof notificationPageSchema>> {
    return this.notifications.list(userId, before);
  }

  @Put('notifications/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  markRead(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: readNotificationsSchema })
    { notificationId }: z.output<typeof readNotificationsSchema>,
  ): Promise<void> {
    return this.notifications.markRead(userId, notificationId);
  }

  @Get('notification-settings')
  async settings(@CurrentAuth() { userId }: Auth): Promise<{ settings: NotificationSetting[] }> {
    return { settings: await this.notifications.settings(userId) };
  }

  @Put('notification-settings')
  @HttpCode(HttpStatus.NO_CONTENT)
  changeSetting(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: changeNotificationSettingSchema })
    body: z.output<typeof changeNotificationSettingSchema>,
  ): Promise<void> {
    return this.notifications.changeSetting(userId, body);
  }
}
