import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { computeEarning, monthRange, type CashClosing, type EarningRole, type EarningRow, type EarningsView, type PaymentMethod } from '@dentclub/shared';
import { and, between, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { clinicToday } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { cashClosings, earningLocks, labOrders, payments, treatmentPlans, users } from '../db/schema';

const DOCTOR_ROLES = ['HEKIM', 'GECE_HEKIMI', 'YONETICI'] as const;

/** Kapalı gün ya da kilitli ay ise ödeme girişi / iptali reddedilir. */
export async function assertPeriodOpen(db: Database, day: string) {
  const [c] = await db.select({ day: cashClosings.day }).from(cashClosings).where(eq(cashClosings.day, day));
  if (c) throw new ConflictException('Bu günün kasası kapatıldı; ödeme girilemez ya da iptal edilemez.');
  const [l] = await db.select({ m: earningLocks.month }).from(earningLocks).where(eq(earningLocks.month, day.slice(0, 7)));
  if (l) throw new ConflictException('Bu ayın hakedişi kilitlendi; ödeme girilemez ya da iptal edilemez.');
}

/** Gün sonu kasa kapanışı ve ay sonu hekim hakedişi (DENT-22). */
@Injectable()
export class EarningsService {
  constructor(@Inject(DB) private readonly db: Database, private readonly accessLog: AccessLogService) {}

  async closing(day: string): Promise<CashClosing | null> {
    const [r] = await this.db.select({ c: cashClosings, by: users.fullName }).from(cashClosings).innerJoin(users, eq(users.id, cashClosings.closedById)).where(eq(cashClosings.day, day));
    if (!r) return null;
    const { c } = r;
    return { day: c.day, totals: c.totals as CashClosing['totals'], expectedCashKurus: c.expectedCashKurus, countedKurus: c.countedKurus, diffKurus: c.countedKurus - c.expectedCashKurus, note: c.note, by: r.by, at: c.closedAt.toISOString() };
  }

  async closeDay(input: { day: string; countedKurus: number; note: string | null }, user: AuthUser): Promise<CashClosing> {
    if (input.day > clinicToday()) throw new BadRequestException('İleri tarihli gün kapatılamaz.');
    const rows = await this.db
      .select({ method: payments.method, refund: payments.refund, amount: payments.amountKurus })
      .from(payments)
      .where(and(eq(payments.paidAt, input.day), isNull(payments.cancelledAt)));
    const totals: Partial<Record<PaymentMethod, number>> = {};
    for (const x of rows) totals[x.method as PaymentMethod] = (totals[x.method as PaymentMethod] ?? 0) + (x.refund ? -x.amount : x.amount);
    const inserted = await this.db
      .insert(cashClosings)
      .values({ day: input.day, totals, expectedCashKurus: totals.NAKIT ?? 0, countedKurus: input.countedKurus, note: input.note, closedById: user.id })
      .onConflictDoNothing()
      .returning({ day: cashClosings.day });
    if (!inserted.length) throw new ConflictException('Bu günün kasası zaten kapatıldı.');
    await this.accessLog.log({ userId: user.id, patientId: null, action: 'kasa:kapat', detail: input.day });
    return (await this.closing(input.day))!;
  }

  async earnings(month: string, user: AuthUser): Promise<EarningsView> {
    const admin = user.role === 'YONETICI';
    const [lock] = await this.db.select({ l: earningLocks, by: users.fullName }).from(earningLocks).innerJoin(users, eq(users.id, earningLocks.lockedById)).where(eq(earningLocks.month, month));
    const { rows, unassignedKurus } = lock ? { rows: lock.l.rows as EarningRow[], unassignedKurus: lock.l.unassignedKurus } : await this.compute(month);
    await this.accessLog.log({ userId: user.id, patientId: null, action: 'hakedis:oku', detail: month });
    return {
      month,
      locked: lock ? { at: lock.l.lockedAt.toISOString(), by: lock.by } : null,
      rows: admin ? rows : rows.filter((r) => r.doctor.id === user.id),
      unassignedKurus: admin ? unassignedKurus : null,
    };
  }

  async lock(month: string, user: AuthUser): Promise<EarningsView> {
    if (user.role !== 'YONETICI') throw new ForbiddenException('Hakedişi yalnız yönetici kilitler.');
    if (month >= clinicToday().slice(0, 7)) throw new BadRequestException('Yalnız biten ay kilitlenir.');
    const { rows, unassignedKurus } = await this.compute(month);
    const ins = await this.db.insert(earningLocks).values({ month, rows, unassignedKurus, lockedById: user.id }).onConflictDoNothing().returning({ m: earningLocks.month });
    if (!ins.length) throw new ConflictException('Bu ay zaten kilitli.');
    await this.accessLog.log({ userId: user.id, patientId: null, action: 'hakedis:kilit', detail: month });
    return this.earnings(month, user);
  }

  private async compute(month: string): Promise<{ rows: EarningRow[]; unassignedKurus: number }> {
    const { from, to } = monthRange(month);
    const pay = await this.db
      .select({
        doctorId: treatmentPlans.doctorId,
        collected: sql<number>`coalesce(sum(case when not ${payments.refund} then ${payments.amountKurus} end), 0)::int`,
        refund: sql<number>`coalesce(sum(case when ${payments.refund} then ${payments.amountKurus} end), 0)::int`,
      })
      .from(payments)
      .leftJoin(treatmentPlans, eq(treatmentPlans.id, payments.planId))
      .where(and(between(payments.paidAt, from, to), isNull(payments.cancelledAt)))
      .groupBy(treatmentPlans.doctorId);
    const labDay = sql`coalesce(${labOrders.deliveredAt}, ${labOrders.sentAt})`;
    const lab = await this.db
      .select({ doctorId: labOrders.doctorId, cost: sql<number>`coalesce(sum(${labOrders.costKurus}), 0)::int` })
      .from(labOrders)
      .where(and(isNotNull(labOrders.costKurus), sql`${labDay} between ${from} and ${to}`))
      .groupBy(labOrders.doctorId);
    const docs = await this.db
      .select({ id: users.id, name: users.fullName, role: users.role, active: users.active })
      .from(users)
      .where(inArray(users.role, [...DOCTOR_ROLES]));
    const byId = new Map<string, { c: number; r: number; l: number }>();
    const get = (id: string) => byId.get(id) ?? byId.set(id, { c: 0, r: 0, l: 0 }).get(id)!;
    let unassignedKurus = 0;
    for (const p of pay) {
      if (!p.doctorId) unassignedKurus += p.collected - p.refund;
      else Object.assign(get(p.doctorId), { c: p.collected, r: p.refund });
    }
    for (const l of lab) get(l.doctorId).l = l.cost;
    const rows: EarningRow[] = docs
      .filter((d) => (d.role !== 'YONETICI' && d.active) || byId.has(d.id))
      .map((d) => {
        const v = byId.get(d.id) ?? { c: 0, r: 0, l: 0 };
        const role = d.role as EarningRole;
        return { doctor: { id: d.id, name: d.name, role }, collectedKurus: v.c, refundKurus: v.r, labKurus: v.l, ...computeEarning(v.c, v.r, v.l, role) };
      })
      .sort((a, b) => a.doctor.name.localeCompare(b.doctor.name, 'tr'));
    return { rows, unassignedKurus };
  }
}
