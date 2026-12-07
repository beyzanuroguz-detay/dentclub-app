import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { LabOrderQuery } from '@dentclub/shared';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import {
  labOrderSchema, labOrderUpdateSchema, labQuerySchema, labSchema, labStatusSchema,
  type LabOrderParsed, type LabOrderUpdateParsed, type LabParsed, type LabStatusParsed,
} from './lab.schema';
import { LabService } from './lab.service';

/** Laboratuvar işleri: hekim ve asistan lab:yaz; lab listesini yönetmek ayar:yonet. */
@Controller()
export class LabController {
  constructor(private readonly lab: LabService) {}

  @RequirePermission('lab:yaz')
  @Get('labs')
  labs(@Query('all') all?: string) {
    return this.lab.labs(all === '1');
  }

  @RequirePermission('ayar:yonet')
  @Post('labs')
  createLab(@Body(new ZodPipe(labSchema)) body: LabParsed) {
    return this.lab.saveLab(body);
  }

  @RequirePermission('ayar:yonet')
  @Patch('labs/:id')
  updateLab(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(labSchema)) body: LabParsed) {
    return this.lab.saveLab(body, id);
  }

  @RequirePermission('lab:yaz')
  @Get('lab/orders')
  orders(@Query(new ZodPipe(labQuerySchema)) q: LabOrderQuery, @CurrentUser() user: AuthUser) {
    return this.lab.orders(q, user);
  }

  /** Gecikme uyarısı: hekim kendi işlerini, asistan ve yönetici hepsini görür. */
  @RequirePermission('lab:yaz')
  @Get('lab/alerts')
  alerts(@CurrentUser() user: AuthUser) {
    return this.lab.alerts(user);
  }

  @RequirePermission('lab:yaz')
  @Get('lab/orders/:id')
  order(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.lab.order(id, user);
  }

  @RequirePermission('lab:yaz')
  @Post('lab/orders')
  create(@Body(new ZodPipe(labOrderSchema)) body: LabOrderParsed, @CurrentUser() user: AuthUser) {
    return this.lab.create(body, user);
  }

  @RequirePermission('lab:yaz')
  @Patch('lab/orders/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(labOrderUpdateSchema)) body: LabOrderUpdateParsed, @CurrentUser() user: AuthUser) {
    return this.lab.update(id, body, user);
  }

  @RequirePermission('lab:yaz')
  @Post('lab/orders/:id/status')
  status(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(labStatusSchema)) body: LabStatusParsed, @CurrentUser() user: AuthUser) {
    return this.lab.setStatus(id, body, user);
  }
}
