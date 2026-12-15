import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { EarningsService } from './earnings.service';
import { allocateSchema, cancelSchema, cashCloseSchema, earningsQuerySchema, monthSchema, overviewSchema, paymentPlanSchema, paymentSchema, type PaymentParsed, type PaymentPlanParsed } from './payments.schema';
import { PaymentsService } from './payments.service';

/** Ödemeler: görmek odeme:oku (hekim, asistan, yönetici), girmek odeme:yaz (asistan, yönetici). */
@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService, private readonly earningsSvc: EarningsService) {}

  @RequirePermission('odeme:oku')
  @Get('patients/:id/account')
  account(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.payments.account(id, user);
  }

  @RequirePermission('odeme:yaz')
  @Post('patients/:id/payments')
  add(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(paymentSchema)) body: PaymentParsed, @CurrentUser() user: AuthUser) {
    return this.payments.addPayment(id, body, user);
  }

  @RequirePermission('odeme:yaz')
  @Post('payments/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelSchema)) body: { reason: string }, @CurrentUser() user: AuthUser) {
    return this.payments.cancelPayment(id, body.reason, user);
  }

  /** DENT-65: avansı (dağıtılmamış ödemeyi) tedavilere mahsup eder; yeni ödeme oluşmaz. */
  @RequirePermission('odeme:yaz')
  @Post('payments/:id/allocations')
  allocate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(allocateSchema)) body: { allocations: { planId: string; amountKurus: number }[] }, @CurrentUser() user: AuthUser) {
    return this.payments.allocate(id, body.allocations, user);
  }

  @RequirePermission('odeme:yaz')
  @Put('plans/:id/payment-plan')
  savePlan(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(paymentPlanSchema)) body: PaymentPlanParsed, @CurrentUser() user: AuthUser) {
    return this.payments.savePaymentPlan(id, body, user);
  }

  @RequirePermission('odeme:oku')
  @Get('payments/overview')
  overview(@Query(new ZodPipe(overviewSchema)) q: { day?: string }, @CurrentUser() user: AuthUser) {
    return this.payments.overview(user, q.day);
  }

  @RequirePermission('odeme:yaz')
  @Post('installments/:id/remind')
  remind(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.payments.remind(id, user);
  }

  // ── DENT-22: gün sonu kasa kapanışı (asistan, yönetici) ve hakediş (yalnız hekimler) ──
  @RequirePermission('odeme:yaz')
  @Post('cash/close')
  closeDay(@Body(new ZodPipe(cashCloseSchema)) body: { day: string; countedKurus: number; note: string | null }, @CurrentUser() user: AuthUser) {
    return this.earningsSvc.closeDay(body, user);
  }

  @RequirePermission('hakedis:oku')
  @Get('earnings')
  earnings(@Query(new ZodPipe(earningsQuerySchema)) q: { month: string }, @CurrentUser() user: AuthUser) {
    return this.earningsSvc.earnings(q.month, user);
  }

  @RequirePermission('hakedis:oku')
  @Post('earnings/:month/lock')
  lock(@Param('month', new ZodPipe(monthSchema)) month: string, @CurrentUser() user: AuthUser) {
    return this.earningsSvc.lock(month, user);
  }
}
