import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { hasPermission, type Role } from '@dentclub/shared';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { consentSchema, templateSchema, type ConsentParsed, type TemplateParsed } from './consents.schema';
import { ConsentsService } from './consents.service';

/** Onam: görmek hasta:oku, imzalatmak onam:yaz (hekim + asistan), şablon düzenlemek ayar:yonet. */
@Controller()
export class ConsentsController {
  constructor(private readonly consents: ConsentsService) {}

  @RequirePermission('hasta:oku')
  @Get('consent-templates')
  templates(@Query('all') all: string | undefined, @CurrentUser() user: AuthUser) {
    return this.consents.templates(all === '1' && hasPermission(user.role as Role, 'ayar:yonet'));
  }

  @RequirePermission('ayar:yonet')
  @Post('consent-templates')
  addTemplate(@Body(new ZodPipe(templateSchema)) body: TemplateParsed, @CurrentUser() user: AuthUser) {
    return this.consents.saveTemplate(body, user);
  }

  @RequirePermission('ayar:yonet')
  @Put('consent-templates/:id')
  editTemplate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(templateSchema)) body: TemplateParsed, @CurrentUser() user: AuthUser) {
    return this.consents.saveTemplate(body, user, id);
  }

  @RequirePermission('hasta:oku')
  @Get('patients/:id/consents')
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.consents.list(id, user);
  }

  @RequirePermission('hasta:oku')
  @Get('patients/:id/consent-status')
  status(@Param('id', ParseUUIDPipe) id: string) {
    return this.consents.status(id);
  }

  @RequirePermission('onam:yaz')
  @Post('patients/:id/consents')
  create(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(consentSchema)) body: ConsentParsed, @CurrentUser() user: AuthUser) {
    return this.consents.create(id, body, user);
  }

  @RequirePermission('hasta:oku')
  @Get('consents/:id/signature')
  signature(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.consents.signature(id, user);
  }
}
