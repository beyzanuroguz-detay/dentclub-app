import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { NotificationsService, type PushSubscriptionInput } from './notifications.service';

const readSchema = z.object({ ids: z.array(z.uuid()).max(200).optional() });
const subscribeSchema = z.object({
  endpoint: z.url().max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(500), auth: z.string().min(4).max(200) }),
});
const unsubscribeSchema = z.object({ endpoint: z.string().max(2000) });

/** Bildirimler ve telefon push aboneliği (DENT-13). Her kullanıcı yalnız kendi bildirimlerini görür. */
@Controller()
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
  ) {}

  @Get('notifications')
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.list(user.id);
  }

  @Post('notifications/read')
  @HttpCode(200)
  read(@Body(new ZodPipe(readSchema)) body: { ids?: string[] }, @CurrentUser() user: AuthUser) {
    return this.notifications.markRead(user.id, body.ids);
  }

  @Get('push/key')
  key() {
    return { publicKey: this.notifications.publicKey };
  }

  @Post('push/subscribe')
  @HttpCode(204)
  async subscribe(@Body(new ZodPipe(subscribeSchema)) body: PushSubscriptionInput, @CurrentUser() user: AuthUser) {
    await this.notifications.subscribe(user.id, body);
  }

  @Post('push/unsubscribe')
  @HttpCode(204)
  async unsubscribe(@Body(new ZodPipe(unsubscribeSchema)) body: { endpoint: string }, @CurrentUser() user: AuthUser) {
    await this.notifications.unsubscribe(user.id, body.endpoint);
  }
}
