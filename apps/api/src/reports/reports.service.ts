import { Inject, Injectable } from '@nestjs/common';
import {
  hasPermission,
  PATIENT_SOURCES,
  type PatientSource,
  percent,
  type RejectReason,
  type ReportDetail,
  type ReportPeriod,
  type ReportSummary,
  type StaffRole,
} from '@dentclub/shared';
import { and, eq, gte, inArray, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { clinicDayRange, clinicToday, toClinicLocal } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { appointments, openingBalances, patients, payments, shifts, treatmentPlans, users } from '../db/schema';
import { PlansService } from '../plans/plans.service';

const DAY = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

const addDays = (date: string, n: number) => toClinicLocal(new Date(clinicDayRange(date).from.getTime() + n * DAY)).date;
const weekdayOf = (date: string) => toClinicLocal(clinicDayRange(date).from).weekday;
const mondayOf = (date: string) => addDays(date, 1 - weekdayOf(date));

interface Bucket { start: string; end: string; label: string }

/** Dönemin dilimleri: hafta = 7 gün, ay = ayın günleri, çeyrek = son 13 hafta. */
export function periodBuckets(period: ReportPeriod, today: string): Bucket[] {
  if (period === 'week') {
    const mon = mondayOf(today);
    return WEEKDAY_LABELS.map((label, i) => ({ start: addDays(mon, i), end: addDays(mon, i + 1), label }));
  }
  if (period === 'month') {
    const first = `${today.slice(0, 8)}01`;
    const out: Bucket[] = [];
    for (let d = first; d.slice(0, 7) === today.slice(0, 7); d = addDays(d, 1)) {
      out.push({ start: d, end: addDays(d, 1), label: String(Number(d.slice(8))) });
    }
    return out;
  }
  const mon = mondayOf(today);
  return Array.from({ length: 13 }, (_, i) => {
    const start = addDays(mon, (i - 12) * 7);
    return { start, end: addDays(start, 7), label: `${Number(start.slice(8))}.${Number(start.slice(5, 7))}` };
  });
}

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
    private readonly plans: PlansService,
  ) {}

  /** Raporlar sayfası (Y-01…Y-06). Hekimler birbirinin rakamını görür; gece hekimi yalnız kendini. */
  async detail(fromDay: string, toDay: string, user: AuthUser, now = new Date()): Promise<ReportDetail> {
    const selfId = hasPermission(user.role, 'rapor:tum-hekimler') ? null : user.id;
    const from = clinicDayRange(fromDay).from;
    const to = clinicDayRange(addDays(toDay, 1)).from;
    const dayOf = (d: Date) => toClinicLocal(d).date;
    const net = (x: { amountKurus: number; refund: boolean }) => (x.refund ? -x.amountKurus : x.amountKurus);

    const appts = await this.db
      .select({ startsAt: appointments.startsAt, status: appointments.status, doctorId: appointments.doctorId })
      .from(appointments)
      .where(and(ne(appointments.status, 'IPTAL'), selfId ? eq(appointments.doctorId, selfId) : undefined, gte(appointments.startsAt, from), lt(appointments.startsAt, to)));
    const pays = await this.db
      .select({ paidAt: payments.paidAt, amountKurus: payments.amountKurus, refund: payments.refund, doctorId: treatmentPlans.doctorId })
      .from(payments)
      .leftJoin(treatmentPlans, eq(treatmentPlans.id, payments.planId))
      .where(and(isNull(payments.cancelledAt), gte(payments.paidAt, fromDay), lte(payments.paidAt, toDay), selfId ? eq(treatmentPlans.doctorId, selfId) : undefined));
    const newPts = await this.db
      .select({ createdAt: patients.createdAt, source: patients.source })
      .from(patients)
      .where(and(gte(patients.createdAt, from), lt(patients.createdAt, to)));

    const daily: ReportDetail['daily'] = [];
    for (let d = fromDay; d <= toDay; d = addDays(d, 1)) {
      const a = appts.filter((r) => dayOf(r.startsAt) === d);
      daily.push({
        date: d,
        appointments: a.length,
        completed: a.filter((r) => r.status === 'TAMAMLANDI').length,
        noShow: a.filter((r) => r.status === 'GELMEDI').length,
        newPatients: newPts.filter((p) => dayOf(p.createdAt) === d).length,
        collectedKurus: pays.filter((p) => p.paidAt === d).reduce((n, p) => n + net(p), 0),
      });
    }

    const srcMap = new Map<PatientSource, number>();
    for (const p of newPts) if (PATIENT_SOURCES.includes(p.source as PatientSource)) srcMap.set(p.source as PatientSource, (srcMap.get(p.source as PatientSource) ?? 0) + 1);
    const sources = [...srcMap].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count);

    // Y-04: dönemde karara bağlanan teklifler + şu an bekleyenler.
    const scopePlan = selfId ? eq(treatmentPlans.doctorId, selfId) : undefined;
    const decided = await this.plans.summaries(
      and(scopePlan, inArray(treatmentPlans.status, ['ONAYLANDI', 'REDDEDILDI']), gte(treatmentPlans.decidedAt, from), lt(treatmentPlans.decidedAt, to)),
      10_000,
    );
    const [{ pending }] = await this.db
      .select({ pending: sql<number>`count(*)::int` })
      .from(treatmentPlans)
      .where(and(scopePlan, eq(treatmentPlans.status, 'TEKLIF')));
    const acc = decided.filter((p) => p.status === 'ONAYLANDI');
    const rej = decided.filter((p) => p.status === 'REDDEDILDI');
    const reasonMap = new Map<RejectReason, number>();
    for (const p of rej) { const r = p.rejectReason ?? 'DIGER'; reasonMap.set(r, (reasonMap.get(r) ?? 0) + 1); }

    // Y-02
    const docs = await this.db
      .select({ id: users.id, name: users.fullName, role: users.role })
      .from(users)
      .where(and(inArray(users.role, ['YONETICI', 'HEKIM', 'GECE_HEKIMI']), selfId ? eq(users.id, selfId) : undefined))
      .orderBy(users.role, users.fullName);
    const doctors = docs
      .map((d) => {
        const a = appts.filter((r) => r.doctorId === d.id);
        const done = a.filter((r) => r.startsAt < now);
        const missed = a.filter((r) => r.status === 'GELMEDI').length;
        return {
          id: d.id, name: d.name, role: d.role as StaffRole,
          appointments: a.length,
          completed: a.filter((r) => r.status === 'TAMAMLANDI').length,
          noShow: missed,
          noShowRate: percent(missed, done.length),
          collectedKurus: pays.filter((p) => p.doctorId === d.id).reduce((n, p) => n + net(p), 0),
          acceptedKurus: acc.filter((p) => p.doctor.id === d.id).reduce((n, p) => n + p.totalKurus, 0),
        };
      })
      .filter((d) => d.appointments || d.collectedKurus || d.acceptedKurus || docs.length <= 4);

    // Y-05 açık bakiye: onaylı plan + açılış bakiyesi − net ödeme.
    const approved = await this.plans.summaries(and(scopePlan, eq(treatmentPlans.status, 'ONAYLANDI')), 100_000);
    const allPays = await this.db
      .select({ patientId: payments.patientId, planId: payments.planId, amountKurus: payments.amountKurus, refund: payments.refund })
      .from(payments)
      .where(isNull(payments.cancelledAt));
    const planIds = new Set(approved.map((p) => p.id));
    const bal = new Map<string, { id: string; name: string; doctor: string | null; remainingKurus: number }>();
    const row = (id: string, name = '', doctor: string | null = null) => {
      let b = bal.get(id);
      if (!b) bal.set(id, (b = { id, name, doctor, remainingKurus: 0 }));
      if (!b.name && name) b.name = name;
      return b;
    };
    for (const p of approved) { const b = row(p.patient.id, p.patient.name, p.doctor.name); b.remainingKurus += p.totalKurus; }
    for (const x of allPays) {
      if (x.planId ? !planIds.has(x.planId) : !!selfId) continue;
      row(x.patientId).remainingKurus -= net(x);
    }
    if (!selfId) {
      const obs = await this.db.select({ patientId: openingBalances.patientId, k: openingBalances.amountKurus }).from(openingBalances);
      for (const o of obs) row(o.patientId).remainingKurus += o.k;
    }
    const open = [...bal.values()].filter((b) => b.remainingKurus > 0);
    const unnamed = open.filter((b) => !b.name).map((b) => b.id);
    if (unnamed.length) {
      const ns = await this.db.select({ id: patients.id, f: patients.firstName, l: patients.lastName }).from(patients).where(inArray(patients.id, unnamed));
      for (const n of ns) bal.get(n.id)!.name = `${n.f} ${n.l}`;
    }
    open.sort((a, b) => b.remainingKurus - a.remainingKurus);

    const due = appts.filter((r) => r.startsAt < now);
    const missed = due.filter((r) => r.status === 'GELMEDI').length;

    await this.accessLog.log({ userId: user.id, action: 'rapor:detay', detail: `${fromDay}..${toDay}` });
    return {
      from: fromDay,
      to: toDay,
      daily,
      doctors,
      unassignedKurus: pays.filter((p) => !p.doctorId).reduce((n, p) => n + net(p), 0),
      sources,
      offers: {
        accepted: acc.length, rejected: rej.length, pending, rate: percent(acc.length, decided.length),
        acceptedKurus: acc.reduce((n, p) => n + p.totalKurus, 0),
        rejectedKurus: rej.reduce((n, p) => n + p.totalKurus, 0),
        reasons: [...reasonMap].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
      },
      balance: { totalKurus: open.reduce((n, b) => n + b.remainingKurus, 0), patientCount: open.length, patients: open.slice(0, 50) },
      noShow: { due: due.length, missed, rate: percent(missed, due.length) },
    };
  }

  async summary(period: ReportPeriod, user: AuthUser, now = new Date()): Promise<ReportSummary> {
    const today = clinicToday(now);
    const buckets = periodBuckets(period, today);
    const from = clinicDayRange(buckets[0].start).from;
    const to = clinicDayRange(buckets[buckets.length - 1].end).from;
    const span = to.getTime() - from.getTime();
    const prevFrom = new Date(from.getTime() - span);

    // Gece hekimi yalnız kendi rakamlarını görür (rapor:tum-hekimler yok).
    const onlySelf = !hasPermission(user.role, 'rapor:tum-hekimler');
    const scope = onlySelf ? eq(appointments.doctorId, user.id) : undefined;
    const live = ne(appointments.status, 'IPTAL');

    const rows = await this.db
      .select({ startsAt: appointments.startsAt, endsAt: appointments.endsAt, doctorId: appointments.doctorId })
      .from(appointments)
      .where(and(live, scope, gte(appointments.startsAt, from), lt(appointments.startsAt, to)));

    const [{ prev }] = await this.db
      .select({ prev: sql<number>`count(*)::int` })
      .from(appointments)
      .where(and(live, scope, gte(appointments.startsAt, prevFrom), lt(appointments.startsAt, from)));

    const counted = buckets.map((b) => {
      const s = clinicDayRange(b.start).from.getTime();
      const e = clinicDayRange(b.end).from.getTime();
      return {
        start: b.start,
        label: b.label,
        count: rows.filter((r) => r.startsAt.getTime() >= s && r.startsAt.getTime() < e).length,
        isCurrent: today >= b.start && today < b.end,
      };
    });

    const srcRows = await this.db
      .select({ source: patients.source, count: sql<number>`count(*)::int` })
      .from(patients)
      .where(and(gte(patients.createdAt, from), lt(patients.createdAt, to)))
      .groupBy(patients.source);
    const sources = srcRows
      .filter((r) => PATIENT_SOURCES.includes(r.source as PatientSource))
      .map((r) => ({ source: r.source as PatientSource, count: r.count }))
      .sort((a, b) => b.count - a.count);

    const noShow = await this.noShowTrend(today, now, scope);
    const doctors = await this.doctorLoad(rows, buckets, onlySelf ? user.id : null);

    await this.accessLog.log({ userId: user.id, action: 'rapor:ozet', detail: period });
    return {
      period,
      from: from.toISOString(),
      to: to.toISOString(),
      buckets: counted,
      total: rows.length,
      previousTotal: prev,
      sources,
      newPatients: sources.reduce((n, s) => n + s.count, 0),
      noShow,
      doctors,
    };
  }

  /** Son 8 hafta: gelmeyen / (zamanı geçmiş, iptal edilmemiş randevu). */
  private async noShowTrend(today: string, now: Date, scope: ReturnType<typeof eq> | undefined) {
    const mon = mondayOf(today);
    const start = clinicDayRange(addDays(mon, -49)).from;
    const rows = await this.db
      .select({ startsAt: appointments.startsAt, status: appointments.status })
      .from(appointments)
      .where(and(scope, ne(appointments.status, 'IPTAL'), gte(appointments.startsAt, start), lt(appointments.startsAt, now)));
    return Array.from({ length: 8 }, (_, i) => {
      const weekStart = addDays(mon, (i - 7) * 7);
      const s = clinicDayRange(weekStart).from.getTime();
      const e = s + 7 * DAY;
      const week = rows.filter((r) => r.startsAt.getTime() >= s && r.startsAt.getTime() < e);
      const missed = week.filter((r) => r.status === 'GELMEDI').length;
      return { weekStart, rate: week.length ? Math.round((missed / week.length) * 100) : null };
    });
  }

  /** Hekim başına randevu sayısı ve randevulu dakika / vardiya dakikası. */
  private async doctorLoad(
    rows: { startsAt: Date; endsAt: Date; doctorId: string }[],
    buckets: Bucket[],
    selfId: string | null,
  ) {
    const docs = await this.db
      .select({ id: users.id, name: users.fullName })
      .from(users)
      .where(
        and(
          eq(users.active, true),
          inArray(users.role, ['YONETICI', 'HEKIM', 'GECE_HEKIMI']),
          sql`exists (select 1 from ${shifts} where ${shifts.userId} = ${users.id})`,
          selfId ? eq(users.id, selfId) : undefined,
        ),
      )
      .orderBy(users.role, users.fullName);
    if (!docs.length) return [];
    const sh = await this.db.select().from(shifts).where(inArray(shifts.userId, docs.map((d) => d.id)));
    const days: string[] = [];
    for (let d = buckets[0].start; d < buckets[buckets.length - 1].end; d = addDays(d, 1)) days.push(d);
    const minutes = (t: string) => {
      const [h, m] = t.split(':').map(Number);
      return h === 0 && m === 0 ? 24 * 60 : h * 60 + m;
    };
    return docs
      .map((d) => {
        const mine = rows.filter((r) => r.doctorId === d.id);
        const shiftMin = days.reduce(
          (n, day) => n + sh.filter((s) => s.userId === d.id && s.weekday === weekdayOf(day)).reduce((m, s) => m + minutes(s.endsAt) - minutes(s.startsAt), 0),
          0,
        );
        const booked = mine.reduce((n, r) => n + (r.endsAt.getTime() - r.startsAt.getTime()) / 60_000, 0);
        return { id: d.id, name: d.name, appointments: mine.length, occupancy: shiftMin ? Math.min(100, Math.round((booked / shiftMin) * 100)) : null };
      })
;
  }
}
