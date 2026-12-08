import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Post } from '@nestjs/common';
import type { AnamnesisData } from '@dentclub/shared';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { anamnesisSchema, AnamnesisService, overrideSchema } from './anamnesis.service';

@Controller('patients/:id')
export class AnamnesisController {
  constructor(private readonly anamnesis: AnamnesisService) {}

  @RequirePermission('hasta:oku')
  @Get('anamnesis')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.anamnesis.get(id, user);
  }

  @RequirePermission('hasta:oku')
  @Get('anamnesis/:version')
  version(@Param('id', ParseUUIDPipe) id: string, @Param('version', ParseIntPipe) version: number, @CurrentUser() user: AuthUser) {
    return this.anamnesis.version(id, version, user);
  }

  @RequirePermission('anamnez:yaz')
  @Post('anamnesis')
  save(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(anamnesisSchema)) body: AnamnesisData, @CurrentUser() user: AuthUser) {
    return this.anamnesis.save(id, body, user);
  }

  @RequirePermission('seans:onayla')
  @Post('alerts/override')
  override(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(overrideSchema)) body: { reason: string }, @CurrentUser() user: AuthUser) {
    return this.anamnesis.override(id, body.reason, user);
  }
}
