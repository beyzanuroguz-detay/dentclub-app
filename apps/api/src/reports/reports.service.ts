import { Inject, Injectable } from '@nestjs/common';
import {
  hasPermission,
  PATIENT_SOURCES,
  type PatientSource,
  type ReportPeriod,
  type ReportSummary,
} from '@dentclub/shared';
import { and, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { clinicDayRange, clinicToday, toClinicLocal } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { appointments, patients, shifts, users } from '../db/schema';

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
  ) {}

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
