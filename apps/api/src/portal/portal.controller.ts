import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import type { AnamnesisData } from '@dentclub/shared';
import { z } from 'zod';
import { anamnesisSchema } from '../anamnesis/anamnesis.service';
import { AuthUser, CurrentUser, Public, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { consentSchema } from '../consents/consents.schema';
import { CurrentPatient, PortalGuard } from './portal.guard';
import { closeRequestSchema, codeRequestSchema, PortalService, requestSchema, verifySchema } from './portal.service';

const replySchema = z.object({ reply: z.enum(['ONAY', 'ERTELE']) });

/** HP-01 giriş ve web sitesinden girişsiz randevu talebi. */
@Public()
@Controller()
export class PortalAuthController {
  constructor(private readonly portal: PortalService) {}

  @Post('portal/auth/code')
  @HttpCode(200)
  code(@Body(new ZodPipe(codeRequestSchema)) b: z.infer<typeof codeRequestSchema>) {
    return this.portal.requestCode(b.phone);
  }

  @Post('portal/auth/verify')
  @HttpCode(200)
  verify(@Body(new ZodPipe(verifySchema)) b: z.infer<typeof verifySchema>) {
    return this.portal.verify(b.phone, b.code, b.patientId);
  }

  @Post('public/appointment-requests')
  publicRequest(@Body(new ZodPipe(requestSchema)) b: z.infer<typeof requestSchema>) {
    return this.portal.createRequest(b, null);
  }
}

/** HP-02…HP-07: hasta oturumu (personel token'ı geçmez). */
@Public()
@UseGuards(PortalGuard)
@Controller('portal')
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get('me')
  home(@CurrentPatient() id: string) {
    return this.portal.home(id);
  }

  @Post('appointments/:id/reply')
  @HttpCode(200)
  reply(@CurrentPatient() id: string, @Param('id', ParseUUIDPipe) aid: string, @Body(new ZodPipe(replySchema)) b: z.infer<typeof replySchema>) {
    return this.portal.answer(id, aid, b.reply);
  }

  @Post('requests')
  request(@CurrentPatient() id: string, @Body(new ZodPipe(requestSchema)) b: z.infer<typeof requestSchema>) {
    return this.portal.createRequest(b, id);
  }

  @Get('plans')
  plans(@CurrentPatient() id: string) {
    return this.portal.plans(id);
  }

  @Get('anamnesis')
  anamnesis(@CurrentPatient() id: string) {
    return this.portal.anamnesis(id);
  }

  @Put('anamnesis')
  saveAnamnesis(@CurrentPatient() id: string, @Body(new ZodPipe(anamnesisSchema)) b: AnamnesisData) {
    return this.portal.saveAnamnesis(id, b);
  }

  @Get('consents')
  consents(@CurrentPatient() id: string) {
    return this.portal.consentList(id);
  }

  @Post('consents')
  sign(@CurrentPatient() id: string, @Body(new ZodPipe(consentSchema)) b: z.infer<typeof consentSchema>) {
    return this.portal.signConsent(id, b);
  }

  @Get('aftercare')
  aftercare(@CurrentPatient() id: string) {
    return this.portal.aftercare(id);
  }
}

/** Personel: online randevu talepleri. */
@Controller('appointment-requests')
export class AppointmentRequestsController {
  constructor(private readonly portal: PortalService) {}

  @Get()
  @RequirePermission('randevu:oku')
  list(@Query('status') status?: string) {
    return this.portal.requests({ status: status === 'BEKLIYOR' || status === 'RANDEVU' || status === 'RED' ? status : undefined });
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission('randevu:yaz')
  close(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(closeRequestSchema)) b: z.infer<typeof closeRequestSchema>, @CurrentUser() user: AuthUser) {
    return this.portal.closeRequest(id, b, user.id);
  }
}
