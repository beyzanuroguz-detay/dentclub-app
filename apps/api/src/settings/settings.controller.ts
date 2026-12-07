import { BadRequestException, Body, Controller, Get, Param, Post, Put, Query, ParseUUIDPipe } from '@nestjs/common';
import { IMPORT_KINDS, type ChannelSettings, type ImportKind } from '@dentclub/shared';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { ZodPipe } from '../common/zod.pipe';
import { accessLogQuerySchema, AccessLogsService, type AccessLogQueryParsed } from './access-logs.service';
import { BackupService } from './backup.service';
import { importSchema, ImportService, type ImportParsed } from './import.service';
import { channelSettingsSchema, messageTemplateSchema, MessagesService, type MessageTemplateParsed } from './messages.service';

/** Ayarlar (DENT-12): erişim logu log:oku; diğerleri ayar:yonet (yönetici). */
@Controller()
export class SettingsController {
  constructor(
    private readonly logs: AccessLogsService,
    private readonly messages: MessagesService,
    private readonly imports: ImportService,
    private readonly backup: BackupService,
    private readonly log: AccessLogService,
  ) {}

  @RequirePermission('log:oku')
  @Get('access-logs')
  accessLogs(@Query(new ZodPipe(accessLogQuerySchema)) q: AccessLogQueryParsed, @CurrentUser() user: AuthUser) {
    return this.logs.list(q, user);
  }

  @RequirePermission('ayar:yonet')
  @Get('message-templates')
  templates() {
    return this.messages.templates();
  }

  @RequirePermission('ayar:yonet')
  @Post('message-templates')
  addTemplate(@Body(new ZodPipe(messageTemplateSchema)) body: MessageTemplateParsed, @CurrentUser() user: AuthUser) {
    return this.messages.save(body, user);
  }

  @RequirePermission('ayar:yonet')
  @Put('message-templates/:id')
  editTemplate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(messageTemplateSchema)) body: MessageTemplateParsed, @CurrentUser() user: AuthUser) {
    return this.messages.save(body, user, id);
  }

  @RequirePermission('ayar:yonet')
  @Get('settings/channels')
  channels() {
    return this.messages.channels();
  }

  @RequirePermission('ayar:yonet')
  @Put('settings/channels')
  saveChannels(@Body(new ZodPipe(channelSettingsSchema)) body: ChannelSettings, @CurrentUser() user: AuthUser) {
    return this.messages.saveChannels(body, user);
  }

  @RequirePermission('ayar:yonet')
  @Post('import/:kind')
  import(@Param('kind') kind: string, @Body(new ZodPipe(importSchema)) body: ImportParsed, @CurrentUser() user: AuthUser) {
    if (!(kind in IMPORT_KINDS)) throw new BadRequestException('Aktarım türü geçersiz.');
    return this.imports.run(kind as ImportKind, body, user);
  }

  @RequirePermission('ayar:yonet')
  @Get('backup')
  backupStatus() {
    return this.backup.status();
  }

  @RequirePermission('ayar:yonet')
  @Post('backup')
  async backupNow(@CurrentUser() user: AuthUser) {
    const s = await this.backup.status();
    if (!s.enabled) throw new BadRequestException('Yedek klasörü tanımlı değil (BACKUP_DIR).');
    const r = await this.backup.run();
    await this.log.log({ userId: user.id, action: 'yedek:al', detail: r.lastError ?? r.last?.file });
    return r;
  }
}
