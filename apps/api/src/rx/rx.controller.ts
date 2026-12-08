import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { prescriptionSchema, rxTemplateSchema, type PrescriptionParsed, type RxTemplateParsed } from './rx.schema';
import { RxService } from './rx.service';

/** Reçete (M08): şablonlar, alerji kontrollü yazım, SMS. e-Reçete entegrasyonu faz 3. */
@Controller()
@RequirePermission('recete:yaz')
export class RxController {
  constructor(private readonly rx: RxService) {}

  @Get('rx/templates')
  templates(@Query('all') all?: string) {
    return this.rx.templates(all === '1');
  }

  @Post('rx/templates')
  createTemplate(@Body(new ZodPipe(rxTemplateSchema)) body: RxTemplateParsed, @CurrentUser() user: AuthUser) {
    return this.rx.saveTemplate(body, user);
  }

  @Patch('rx/templates/:id')
  updateTemplate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(rxTemplateSchema)) body: RxTemplateParsed, @CurrentUser() user: AuthUser) {
    return this.rx.saveTemplate(body, user, id);
  }

  @Get('patients/:id/prescriptions')
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.rx.list(id, user);
  }

  @Post('patients/:id/prescriptions')
  create(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(prescriptionSchema)) body: PrescriptionParsed, @CurrentUser() user: AuthUser) {
    return this.rx.create(id, body, user);
  }

  @Post('prescriptions/:id/sms')
  sms(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.rx.sms(id, user);
  }
}
