import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  allocateInstallments, formatKurus, INSTALLMENT_UPCOMING_DAYS, paymentPlanError,
  type DueInstallment, type PatientAccount, type PaymentMethod, type PaymentOverview, type PaymentPlanType, type PaymentPlanView, type PaymentView, type PlanAccount,
} from '@dentclub/shared';
import { and, asc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { clinicToday } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { installments, labOrders, openingBalances, patients, paymentPlans, payments, treatmentPlans, users } from '../db/schema';
import { NotificationsService } from '../mobile/notifications.service';
import { PlansService } from '../plans/plans.service';
import { assertPeriodOpen, EarningsService } from './earnings.service';
import type { PaymentParsed, PaymentPlanParsed } from './payments.schema';

const creator = alias(users, 'creator');
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const own = (u: AuthUser) => u.role === 'HEKIM' || u.role === 'GECE_HEKIMI';

/** Ödeme ve taksit takibi (Ö-01…Ö-04). Uygulama ödeme almaz, yalnız kaydeder. */
@Injectable()
export class PaymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Ödeme');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
    private readonly plans: PlansService,
    private readonly notifications: NotificationsService,
    private readonly earnings: EarningsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) return;
    const run = () => this.runAlerts().catch((e) => this.logger.warn(`Gecikme kontrolü: ${(e as Error).message}`));
    setTimeout(run, 10_000);
    this.timer = setInterval(run, 60 * 60 * 1000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ── Ö-01 Hasta hesabı ──
  async account(patientId: string, user: AuthUser): Promise<PatientAccount> {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
    const today = clinicToday();
    const plans = await this.plans.summaries(and(eq(treatmentPlans.patientId, patientId), eq(treatmentPlans.status, 'ONAYLANDI')));
    const pays = await this.paymentViews(eq(payments.patientId, patientId));
    const [ob] = await this.db.select({ k: sql<number>`coalesce(sum(${openingBalances.amountKurus}), 0)::int` }).from(openingBalances).where(eq(openingBalances.patientId, patientId));
    const pp = await this.paymentPlansOf(plans.map((x) => x.id));
    // Plan revize edilince ödemeler eski sürümde kalır: ödeme, aynı kökün onaylı sürümüne sayılır; onaylı sürüm yoksa genel ödemedir.
    const roots = new Map((await this.db.select({ id: treatmentPlans.id, root: treatmentPlans.rootId }).from(treatmentPlans).where(eq(treatmentPlans.patientId, patientId))).map((r) => [r.id, r.root]));
    const byRoot = new Map(plans.map((pl) => [roots.get(pl.id), pl.id]));
    const owner = (planId: string | null) => (planId ? byRoot.get(roots.get(planId)) ?? null : null);
    const net = (planId: string | null) => pays.filter((x) => !x.cancelledAt && owner(x.planId) === planId).reduce((n, x) => n + (x.refund ? -x.amountKurus : x.amountKurus), 0);
    let lateKurus = 0;
    const accounts: PlanAccount[] = plans.map((pl) => {
      const paid = net(pl.id);
      const plan = pp.get(pl.id) ?? null;
      const view = plan ? this.planView(plan, paid, today) : null;
      lateKurus += view?.installments.filter((i) => i.status === 'GECIKTI').reduce((n, i) => n + i.amountKurus - i.paidKurus, 0) ?? 0;
      return { planId: pl.id, title: pl.title, doctor: pl.doctor, approvedAt: null, totalKurus: pl.totalKurus, paidKurus: paid, remainingKurus: pl.totalKurus - paid, paymentPlan: view };
    });
    const generalPaid = net(null);
    const total = ob.k + accounts.reduce((n, a) => n + a.totalKurus, 0);
    const paid = generalPaid + accounts.reduce((n, a) => n + a.paidKurus, 0);
    await this.accessLog.log({ userId: user.id, patientId, action: 'odeme:goruntule' });
    return { patientId, openingKurus: ob.k, generalPaidKurus: generalPaid, plans: accounts, totalKurus: total, paidKurus: paid, remainingKurus: total - paid, lateKurus, payments: pays };
  }

  // ── Ö-02 Ödeme planı ──
  async savePaymentPlan(planId: string, input: PaymentPlanParsed, user: AuthUser): Promise<PaymentPlanView> {
    const [pl] = await this.plans.summaries(eq(treatmentPlans.id, planId), 1);
    if (!pl) throw new NotFoundException('Tedavi planı bulunamadı.');
    if (pl.status !== 'ONAYLANDI') throw new ConflictException('Ödeme planı yalnız onaylı tedavi planına yapılır.');
    const err = paymentPlanError(input, pl.totalKurus);
    if (err) throw new BadRequestException(err);
    const rows = [...input.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    await this.db.transaction(async (tx) => {
      const [old] = await tx.select({ id: paymentPlans.id }).from(paymentPlans).where(eq(paymentPlans.planId, planId));
      if (old) await tx.delete(paymentPlans).where(eq(paymentPlans.id, old.id));
      const [pp] = await tx.insert(paymentPlans).values({ planId, type: input.type, downKurus: input.downKurus, note: input.note, createdById: user.id }).returning();
      if (rows.length) await tx.insert(installments).values(rows.map((r, i) => ({ paymentPlanId: pp.id, no: i + 1, dueDate: r.dueDate, amountKurus: r.amountKurus, note: r.note })));
    });
    await this.accessLog.log({ userId: user.id, patientId: pl.patient.id, action: 'odeme-plani:guncelle', detail: `${input.type} · ${rows.length} vade` });
    const paid = (await this.paymentViews(eq(payments.planId, planId))).filter((x) => !x.cancelledAt).reduce((n, x) => n + (x.refund ? -x.amountKurus : x.amountKurus), 0);
    return this.planView((await this.paymentPlansOf([planId])).get(planId)!, paid, clinicToday());
  }

  // ── Ö-03 Tahsilat ──
  async addPayment(patientId: string, input: PaymentParsed, user: AuthUser): Promise<PaymentView> {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
    if (input.paidAt > clinicToday()) throw new BadRequestException('İleri tarihli ödeme girilemez.');
    await assertPeriodOpen(this.db, input.paidAt);
    if (input.planId) {
      const [pl] = await this.db.select({ patientId: treatmentPlans.patientId, status: treatmentPlans.status }).from(treatmentPlans).where(eq(treatmentPlans.id, input.planId));
      if (!pl || pl.patientId !== patientId) throw new BadRequestException('Plan bu hastaya ait değil.');
      if (pl.status !== 'ONAYLANDI') throw new ConflictException('Ödeme yalnız onaylı plana bağlanır.');
    }
    const [row] = await this.db.insert(payments).values({ ...input, patientId, createdById: user.id }).returning({ id: payments.id });
    await this.accessLog.log({ userId: user.id, patientId, action: 'odeme:olustur', detail: `${input.refund ? 'İade ' : ''}${formatKurus(input.amountKurus)} · ${input.method}` });
    return (await this.paymentViews(eq(payments.id, row.id)))[0];
  }

  async cancelPayment(id: string, reason: string, user: AuthUser): Promise<PaymentView> {
    const [cur] = await this.db.select({ paidAt: payments.paidAt }).from(payments).where(eq(payments.id, id));
    if (cur) await assertPeriodOpen(this.db, cur.paidAt);
    const [row] = await this.db.update(payments).set({ cancelledAt: new Date(), cancelledById: user.id, cancelReason: reason }).where(and(eq(payments.id, id), isNull(payments.cancelledAt))).returning();
    if (!row) throw new NotFoundException('Ödeme bulunamadı ya da zaten iptal.');
    await this.accessLog.log({ userId: user.id, patientId: row.patientId, action: 'odeme:iptal', detail: reason });
    return (await this.paymentViews(eq(payments.id, id)))[0];
  }

  // ── Ö-04 Vadesi gelen / geciken taksitler ve gün sonu ──
  async overview(user: AuthUser, dayQ?: string): Promise<PaymentOverview> {
    const today = clinicToday();
    const dues = await this.dueInstallments(today, addDays(today, INSTALLMENT_UPCOMING_DAYS), own(user) ? user.id : null);
    const day = dayQ ?? today;
    const list = await this.paymentViews(and(eq(payments.paidAt, day), isNull(payments.cancelledAt), own(user) ? eq(treatmentPlans.doctorId, user.id) : undefined), true);
    const dayTotals: Partial<Record<PaymentMethod, number>> = {};
    for (const x of list) dayTotals[x.method] = (dayTotals[x.method] ?? 0) + (x.refund ? -x.amountKurus : x.amountKurus);
    await this.accessLog.log({ userId: user.id, patientId: null, action: 'odeme:geciken-liste' });
    return { late: dues.filter((d) => d.lateDays > 0), upcoming: dues.filter((d) => d.lateDays === 0), day, dayTotals, dayPayments: list as PaymentOverview['dayPayments'], closing: await this.earnings.closing(day) };
  }

  /** Hastaya hatırlatma kaydı; mesaj metninde tutar yer almaz (gönderim kanalı bağlanınca gider). */
  async remind(installmentId: string, user: AuthUser): Promise<{ remindedAt: string }> {
    const [r] = await this.db
      .select({ id: installments.id, patientId: treatmentPlans.patientId })
      .from(installments).innerJoin(paymentPlans, eq(paymentPlans.id, installments.paymentPlanId)).innerJoin(treatmentPlans, eq(treatmentPlans.id, paymentPlans.planId))
      .where(eq(installments.id, installmentId));
    if (!r) throw new NotFoundException('Taksit bulunamadı.');
    const at = new Date();
    await this.db.update(installments).set({ remindedAt: at }).where(eq(installments.id, installmentId));
    await this.accessLog.log({ userId: user.id, patientId: r.patientId, action: 'odeme:hatirlat' });
    return { remindedAt: at.toISOString() };
  }

  /** Geciken taksit ve laboratuvar işleri için hekim + asistanlara bir kez bildirim (saatlik). */
  async runAlerts(today = clinicToday()): Promise<{ installments: number; lab: number }> {
    const assistants = (await this.db.select({ id: users.id }).from(users).where(and(eq(users.role, 'ASISTAN'), eq(users.active, true)))).map((u) => u.id);
    const to = (doctorId: string) => [...new Set([doctorId, ...assistants])];
    const late = (await this.dueInstallments(today, today, null)).filter((d) => d.lateDays > 0);
    const [already] = late.length
      ? [await this.db.select({ id: installments.id }).from(installments).where(and(inArray(installments.id, late.map((d) => d.id)), sql`${installments.lateNotifiedAt} is not null`))]
      : [[]];
    const done = new Set(already.map((x) => x.id));
    let n = 0;
    for (const d of late.filter((x) => !done.has(x.id))) {
      for (const u of to(d.doctor.id)) {
        await this.notifications.notify(u, { kind: 'ODEME_GECIKME', title: 'Taksit gecikti', body: `${d.patient.name} · ${d.planTitle} · ${d.no}/${d.count}. vade ${d.lateDays} gün geçti`, link: `hastalar/${d.patient.id}/odeme` });
      }
      await this.db.update(installments).set({ lateNotifiedAt: new Date() }).where(eq(installments.id, d.id));
      n++;
    }
    const labs = await this.db
      .select({ id: labOrders.id, no: labOrders.no, doctorId: labOrders.doctorId, workType: labOrders.workType, patientId: labOrders.patientId, f: patients.firstName, l: patients.lastName })
      .from(labOrders).innerJoin(patients, eq(patients.id, labOrders.patientId))
      .where(and(eq(labOrders.status, 'LABDA'), lt(labOrders.dueDate, today), isNull(labOrders.lateNotifiedAt)));
    for (const o of labs) {
      for (const u of to(o.doctorId)) await this.notifications.notify(u, { kind: 'LAB_GECIKME', title: 'Laboratuvar işi gecikti', body: `#${o.no} ${o.f} ${o.l} · ${o.workType}`, link: 'lab' });
      await this.db.update(labOrders).set({ lateNotifiedAt: new Date() }).where(eq(labOrders.id, o.id));
    }
    return { installments: n, lab: labs.length };
  }

  // ── yardımcılar ──
  private async dueInstallments(today: string, until: string, doctorId: string | null): Promise<DueInstallment[]> {
    const rows = await this.db
      .select({ i: installments, pp: paymentPlans, planTitle: treatmentPlans.title, doctorId: treatmentPlans.doctorId, rootId: treatmentPlans.rootId, doctorName: users.fullName, pid: patients.id, f: patients.firstName, l: patients.lastName, phone: patients.phone })
      .from(installments)
      .innerJoin(paymentPlans, eq(paymentPlans.id, installments.paymentPlanId))
      .innerJoin(treatmentPlans, eq(treatmentPlans.id, paymentPlans.planId))
      .innerJoin(users, eq(users.id, treatmentPlans.doctorId))
      .innerJoin(patients, eq(patients.id, treatmentPlans.patientId))
      .where(and(eq(treatmentPlans.status, 'ONAYLANDI'), doctorId ? eq(treatmentPlans.doctorId, doctorId) : undefined))
      .orderBy(asc(installments.dueDate));
    if (!rows.length) return [];
    const planIds = [...new Set(rows.map((r) => r.pp.planId))];
    const rootOf = new Map(rows.map((r) => [r.pp.planId, r.rootId]));
    const paidPlan = alias(treatmentPlans, 'paid_plan');
    const paidRows = await this.db
      .select({ root: paidPlan.rootId, k: sql<number>`coalesce(sum(case when ${payments.refund} then -${payments.amountKurus} else ${payments.amountKurus} end), 0)::int` })
      .from(payments).innerJoin(paidPlan, eq(paidPlan.id, payments.planId))
      .where(and(inArray(paidPlan.rootId, [...new Set(rootOf.values())]), isNull(payments.cancelledAt))).groupBy(paidPlan.rootId);
    const paid = planIds.map((planId) => ({ planId, k: paidRows.find((x) => x.root === rootOf.get(planId))?.k ?? 0 }));
    const out: DueInstallment[] = [];
    for (const planId of planIds) {
      const mine = rows.filter((r) => r.pp.planId === planId);
      const alloc = allocateInstallments(mine[0].pp.downKurus, mine.map((r) => ({ ...r, dueDate: r.i.dueDate, amountKurus: r.i.amountKurus })), paid.find((x) => x.planId === planId)?.k ?? 0, today);
      for (const a of alloc) {
        if (a.status === 'ODENDI' || a.dueDate > until) continue;
        out.push({
          id: a.i.id, patient: { id: a.pid, name: `${a.f} ${a.l}`, phone: a.phone }, doctor: { id: a.doctorId, name: a.doctorName },
          planId, planTitle: a.planTitle, type: a.pp.type as PaymentPlanType, no: a.i.no, count: mine.length,
          dueDate: a.dueDate, amountKurus: a.amountKurus, paidKurus: a.paidKurus, lateDays: a.lateDays, remindedAt: a.i.remindedAt?.toISOString() ?? null,
        });
      }
    }
    return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  private async paymentPlansOf(planIds: string[]) {
    const map = new Map<string, { pp: typeof paymentPlans.$inferSelect; items: (typeof installments.$inferSelect)[] }>();
    if (!planIds.length) return map;
    const pps = await this.db.select().from(paymentPlans).where(inArray(paymentPlans.planId, planIds));
    const its = pps.length ? await this.db.select().from(installments).where(inArray(installments.paymentPlanId, pps.map((x) => x.id))).orderBy(asc(installments.no)) : [];
    for (const pp of pps) map.set(pp.planId, { pp, items: its.filter((i) => i.paymentPlanId === pp.id) });
    return map;
  }

  private planView({ pp, items }: { pp: typeof paymentPlans.$inferSelect; items: (typeof installments.$inferSelect)[] }, paid: number, today: string): PaymentPlanView {
    return {
      id: pp.id, type: pp.type as PaymentPlanType, downKurus: pp.downKurus, note: pp.note, createdAt: pp.createdAt.toISOString(),
      installments: allocateInstallments(pp.downKurus, items, paid, today).map((i) => ({
        id: i.id, no: i.no, dueDate: i.dueDate, amountKurus: i.amountKurus, paidKurus: i.paidKurus, status: i.status, lateDays: i.lateDays, note: i.note, remindedAt: i.remindedAt?.toISOString() ?? null,
      })),
    };
  }

  private async paymentViews(where: ReturnType<typeof and>, withPatient = false): Promise<(PaymentView & { patientName?: string })[]> {
    const rows = await this.db
      .select({ p: payments, planTitle: treatmentPlans.title, by: creator.fullName, f: patients.firstName, l: patients.lastName })
      .from(payments)
      .leftJoin(treatmentPlans, eq(treatmentPlans.id, payments.planId))
      .innerJoin(creator, eq(creator.id, payments.createdById))
      .innerJoin(patients, eq(patients.id, payments.patientId))
      .where(where)
      .orderBy(sql`${payments.paidAt} desc, ${payments.createdAt} desc`);
    return rows.map(({ p, planTitle, by, f, l }) => ({
      id: p.id, patientId: p.patientId, planId: p.planId, planTitle, amountKurus: p.amountKurus, method: p.method as PaymentMethod, cardInstallments: p.cardInstallments,
      refund: p.refund, paidAt: p.paidAt, note: p.note, by, createdAt: p.createdAt.toISOString(), cancelledAt: p.cancelledAt?.toISOString() ?? null, cancelReason: p.cancelReason,
      ...(withPatient ? { patientName: `${f} ${l}` } : {}),
    }));
  }
}
