import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import type { RecallKind, ReminderReply } from '@dentclub/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, Public, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { RECALL_KIND_KEYS, RecallService } from './recall.service';

const sendSchema = z.object({
  kind: z.enum(RECALL_KIND_KEYS, { message: 'Hatırlatma türü seçilmeli' }),
  patientIds: z.array(z.uuid()).min(1, 'En az bir hasta seçilmeli').max(500),
});
const answerSchema = z.object({ reply: z.enum(['ONAY', 'ERTELE']) });
const tokenOk = (t: string) => /^[\w-]{20,40}$/.test(t);

/** Hatırlatmalar: listeyi görmek hasta:oku, göndermek randevu:yaz. Hastanın onay/erteleme bağlantısı oturumsuz. */
@Controller()
export class RecallController {
  constructor(private readonly recall: RecallService) {}

  @RequirePermission('hasta:oku')
  @Get('recall')
  overview() {
    return this.recall.overview();
  }

  @RequirePermission('randevu:yaz')
  @Post('recall/send')
  send(@Body(new ZodPipe(sendSchema)) body: { kind: RecallKind; patientIds: string[] }, @CurrentUser() user: AuthUser) {
    return this.recall.send(body.kind, body.patientIds, user);
  }

  @Public()
  @Get('public/reminders/:token')
  view(@Param('token') token: string) {
    return this.recall.publicView(tokenOk(token) ? token : '-');
  }

  @Public()
  @Post('public/reminders/:token')
  answer(@Param('token') token: string, @Body(new ZodPipe(answerSchema)) body: { reply: ReminderReply }) {
    return this.recall.answer(tokenOk(token) ? token : '-', body.reply);
  }
}
