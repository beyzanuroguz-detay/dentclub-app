import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { hasPermission, PLAN_STATUSES, type PlanStatus, type Role } from '@dentclub/shared';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { approveSchema, planSchema, priceItemSchema, rejectSchema, type PlanParsed, type PriceItemParsed, type RejectParsed } from './plans.schema';
import { PlansService } from './plans.service';

/**
 * Fiyat listesi ve tedavi planları.
 * Görmek plan:oku (asistan dahil), yazmak plan:yaz (hekim), indirim/fiyat değişikliği plan:indirim (servis içinde),
 * fiyat listesini düzenlemek ayar:yonet (yönetici).
 */
@Controller()
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @RequirePermission('fiyat:oku')
  @Get('price-items')
  priceList(@Query('all') all: string | undefined, @CurrentUser() user: AuthUser) {
    return this.plans.priceList(all === '1' && hasPermission(user.role as Role, 'ayar:yonet'));
  }

  @RequirePermission('ayar:yonet')
  @Post('price-items')
  addPrice(@Body(new ZodPipe(priceItemSchema)) body: PriceItemParsed, @CurrentUser() user: AuthUser) {
    return this.plans.savePriceItem(body, user);
  }

  @RequirePermission('ayar:yonet')
  @Put('price-items/:id')
  editPrice(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(priceItemSchema)) body: PriceItemParsed, @CurrentUser() user: AuthUser) {
    return this.plans.savePriceItem(body, user, id);
  }

  @RequirePermission('plan:oku')
  @Get('patients/:id/plans')
  forPatient(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.plans.listForPatient(id, user);
  }

  @RequirePermission('plan:yaz')
  @Post('patients/:id/plans')
  create(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(planSchema)) body: PlanParsed, @CurrentUser() user: AuthUser) {
    return this.plans.create(id, body, user);
  }

  @RequirePermission('plan:oku')
  @Get('plans')
  list(@Query('status') status: string | undefined, @CurrentUser() user: AuthUser) {
    if (status && !PLAN_STATUSES.includes(status as PlanStatus)) throw new BadRequestException('Geçersiz durum.');
    return this.plans.listAll(status as PlanStatus | undefined, user);
  }

  @RequirePermission('fiyat:oku')
  @Get('plans/campaign')
  campaign(@CurrentUser() user: AuthUser) {
    return this.plans.campaign(user);
  }

  @RequirePermission('plan:oku')
  @Get('plans/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.plans.get(id, user);
  }

  @RequirePermission('plan:yaz')
  @Put('plans/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(planSchema)) body: PlanParsed, @CurrentUser() user: AuthUser) {
    return this.plans.update(id, body, user);
  }

  @RequirePermission('plan:yaz')
  @Post('plans/:id/offer')
  offer(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.plans.offer(id, user);
  }

  @RequirePermission('plan:yaz')
  @Post('plans/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(approveSchema)) body: { optionId: string }, @CurrentUser() user: AuthUser) {
    return this.plans.approve(id, body.optionId, user);
  }

  @RequirePermission('plan:yaz')
  @Post('plans/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(rejectSchema)) body: RejectParsed, @CurrentUser() user: AuthUser) {
    return this.plans.reject(id, body, user);
  }
}
