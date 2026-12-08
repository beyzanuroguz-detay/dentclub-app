import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  APPOINTMENT_RANGE_MAX_DAYS,
  APPOINTMENT_STATUSES,
  APPOINTMENT_TRANSITIONS,
  INACTIVE_STATUSES,
  isDoctorRole,
  MOVABLE_STATUSES,
  type AppointmentView,
  type DashboardToday,
} from '@dentclub/shared';
import { and, asc, desc, eq, gt, gte, inArray, lt, ne, notInArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { AccessLogService } from '../common/access-log.service';
import { clinicDayRange, clinicToday, toClinicLocal } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { NotificationsService } from '../mobile/notifications.service';
import { appointments, patients, procedureTypes, shifts, units, users } from '../db/schema';
import { RecallService } from '../recall/recall.service';

export const createAppointmentSchema = z.object({
  patientId: z.uuid('Hasta seçilmeli'),
  doctorId: z.uuid('Hekim seçilmeli'),
  unitId: z.uuid().nullable().optional(),
  procedureTypeId: z.uuid().nullable().optional(),
  startsAt: z.iso.datetime({ offset: true, message: 'Başlangıç saati geçersiz' }),
  /** Verilmezse işlem tipinin standart süresi kullanılır. */
  durationMin: z.number().int().min(5).max(480).optional(),
  isEmergency: z.boolean().default(false),
  note: z.string().trim().max(1000).optional(),
  /** Kullanıcı mesai dışı saati onay penceresinde kabul etti. */
  offShiftConfirmed: z.boolean().default(false),
});
export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;

export const moveAppointmentSchema = z
  .object({
    startsAt: z.iso.datetime({ offset: true, message: 'Başlangıç saati geçersiz' }).optional(),
    doctorId: z.uuid('Hekim seçilmeli').optional(),
    durationMin: z.number().int().min(5).max(480).optional(),
    offShiftConfirmed: z.boolean().default(false),
  })
  .refine((v) => v.startsAt !== undefined || v.doctorId !== undefined || v.durationMin !== undefined, 'Değişiklik yok.');
export type MoveAppointmentInput = z.infer<typeof moveAppointmentSchema>;

export const statusChangeSchema = z.object({
  status: z.enum(APPOINTMENT_STATUSES),
  cancelReason: z.string().trim().max(500).optional(),
});
export type StatusChangeInput = z.infer<typeof statusChangeSchema>;

const INACTIVE = [...INACTIVE_STATUSES];

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
interface Slot { doctorId: string; unitId: string | null; startsAt: Date; endsAt: Date; exceptId?: string }

const doctor = alias(users, 'doctor');

/**
 * Alt sorgularda dış tablodaki hasta kimliği. Tek tablodan seçimde Drizzle sütunu
 * tablo adı olmadan yazar ("id"); alt sorguda bu iç tabloya bağlanır. Bu yüzden açık yazılır.
 */
export const PATIENT_ID = sql.raw('"patients"."id"');

/** Hastanın son anamnezindeki kritik uyarılar. */
export const latestCritical = sql<string[]>`coalesce((select ar.critical from anamnesis_records ar where ar.patient_id = ${PATIENT_ID} order by ar.version desc limit 1), '{}')`;

/** Bildirim metni için klinik saatiyle "12.12 14:30". */
function when(iso: string): string {
  const { date, time } = toClinicLocal(new Date(iso));
  return `${date.slice(8, 10)}.${date.slice(5, 7)} ${time.slice(0, 5)}`;
}

const span = (a: { startsAt: string; endsAt: string }) => `${when(a.startsAt)}–${toClinicLocal(new Date(a.endsAt)).time.slice(0, 5)}`;

@Injectable()
export class AppointmentsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
    private readonly recall: RecallService,
    private readonly notifications: NotificationsService,
  ) {}

  private baseQuery() {
    return this.db
      .select({
        id: appointments.id,
        startsAt: appointments.startsAt,
        endsAt: appointments.endsAt,
        status: appointments.status,
        isEmergency: appointments.isEmergency,
        note: appointments.note,
        patientId: patients.id,
        patientFirst: patients.firstName,
        patientLast: patients.lastName,
        patientPhone: patients.phone,
        noShowCount: sql<number>`(select count(*)::int from ${appointments} a2 where a2.patient_id = ${patients.id} and a2.status = 'GELMEDI')`,
        alerts: latestCritical,
        doctorId: doctor.id,
        doctorName: doctor.fullName,
        unitId: units.id,
        unitName: units.name,
        procedureId: procedureTypes.id,
        procedureName: procedureTypes.name,
      })
      .from(appointments)
      .innerJoin(patients, eq(patients.id, appointments.patientId))
      .innerJoin(doctor, eq(doctor.id, appointments.doctorId))
      .leftJoin(units, eq(units.id, appointments.unitId))
      .leftJoin(procedureTypes, eq(procedureTypes.id, appointments.procedureTypeId));
  }

  private toView(r: Awaited<ReturnType<AppointmentsService['baseQuery']>>[number]): AppointmentView {
    return {
      id: r.id,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      status: r.status,
      isEmergency: r.isEmergency,
      note: r.note,
      patient: { id: r.patientId, name: `${r.patientFirst} ${r.patientLast}`, phone: r.patientPhone, noShowCount: r.noShowCount, alerts: r.alerts },
      doctor: { id: r.doctorId, name: r.doctorName },
      unit: r.unitId ? { id: r.unitId, name: r.unitName! } : null,
      procedure: r.procedureId ? { id: r.procedureId, name: r.procedureName! } : null,
    };
  }

  /** Hasta kartı için randevu geçmişi, yeniden eskiye. */
  async listForPatient(patientId: string, limit = 50): Promise<AppointmentView[]> {
    const rows = await this.baseQuery()
      .where(eq(appointments.patientId, patientId))
      .orderBy(desc(appointments.startsAt))
      .limit(limit);
    return rows.map((r) => this.toView(r));
  }

  async listDay(date: string, userId: string): Promise<AppointmentView[]> {
    let range;
    try {
      range = clinicDayRange(date);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const rows = await this.baseQuery()
      .where(and(gte(appointments.startsAt, range.from), lt(appointments.startsAt, range.to)))
      .orderBy(asc(appointments.startsAt));
    await this.accessLog.log({ userId, action: 'randevu:listele', detail: date });
    return rows.map((r) => this.toView(r));
  }

  /** Hafta ve ay görünümü: tek sorgu, erişim loguna tek satır. */
  async listRange(from: string, to: string, userId: string): Promise<AppointmentView[]> {
    let start: Date;
    let end: Date;
    try {
      start = clinicDayRange(from).from;
      end = clinicDayRange(to).to;
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const days = (end.getTime() - start.getTime()) / 86_400_000;
    if (!(days >= 1 && days <= APPOINTMENT_RANGE_MAX_DAYS)) {
      throw new BadRequestException(`Tarih aralığı 1–${APPOINTMENT_RANGE_MAX_DAYS} gün olmalı.`);
    }
    const rows = await this.baseQuery()
      .where(and(gte(appointments.startsAt, start), lt(appointments.startsAt, end)))
      .orderBy(asc(appointments.startsAt));
    await this.accessLog.log({ userId, action: 'randevu:listele', detail: `${from} – ${to}` });
    return rows.map((r) => this.toView(r));
  }

  async create(input: CreateAppointmentInput, userId: string): Promise<AppointmentView> {
    const startsAt = new Date(input.startsAt);
    let duration = input.durationMin;
    if (!duration && input.procedureTypeId) {
      const [p] = await this.db.select().from(procedureTypes).where(eq(procedureTypes.id, input.procedureTypeId));
      duration = p?.defaultDurationMin;
    }
    const endsAt = new Date(startsAt.getTime() + (duration ?? 60) * 60_000);

    const slot = { doctorId: input.doctorId, unitId: input.unitId ?? null, startsAt, endsAt };
    // Çakışma her durumda reddedilir. Mesai dışı yalnız onayla; acil hasta onaysız da alınır.
    const { id, offShift } = await this.inSlot(slot, input.offShiftConfirmed || input.isEmergency, async (tx) => {
      const [a] = await tx
        .insert(appointments)
        .values({
          patientId: input.patientId,
          doctorId: input.doctorId,
          unitId: input.unitId ?? null,
          procedureTypeId: input.procedureTypeId ?? null,
          startsAt,
          endsAt,
          isEmergency: input.isEmergency,
          note: input.note || null,
          createdById: userId,
        })
        .returning({ id: appointments.id });
      return a.id;
    });
    await this.accessLog.log({ userId, patientId: input.patientId, action: 'randevu:olustur' });
    const view = await this.getById(id);
    if (offShift) await this.logOffShift(view, userId);
    if (input.doctorId !== userId) {
      await this.notifications.notify(input.doctorId, {
        kind: 'YENI_RANDEVU',
        title: input.isEmergency ? 'Acil randevu eklendi' : 'Yeni randevu',
        body: `${view.patient.name} · ${when(view.startsAt)}${view.procedure ? ` · ${view.procedure.name}` : ''}`,
        link: `hastalar/${view.patient.id}`,
      });
    }
    return view;
  }

  /**
   * Saati, günü, hekimi ya da süreyi değiştirir; ünit aynı kalır.
   * Gün ya da saat değişirse hastanın onayı düşer ve eski bağlantı geçersiz olur; yalnız hekim ya da süre değişimi hastayı etkilemez.
   */
  async move(id: string, input: MoveAppointmentInput, userId: string): Promise<AppointmentView> {
    const current = await this.getById(id);
    if (!MOVABLE_STATUSES.includes(current.status)) {
      throw new BadRequestException('Yalnız planlanan ya da onaylanan randevu taşınabilir.');
    }
    const startsAt = new Date(input.startsAt ?? current.startsAt);
    const duration = input.durationMin ?? Math.round((Date.parse(current.endsAt) - Date.parse(current.startsAt)) / 60_000);
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    const doctorId = input.doctorId ?? current.doctor.id;
    if (doctorId !== current.doctor.id) {
      const [u] = await this.db.select({ role: users.role, active: users.active }).from(users).where(eq(users.id, doctorId));
      if (!u?.active || !isDoctorRole(u.role)) throw new BadRequestException('Seçilen kişi randevu alabilen bir hekim değil.');
    }
    const slot = { doctorId, unitId: current.unit?.id ?? null, startsAt, endsAt, exceptId: id };
    const timeChanged = startsAt.getTime() !== Date.parse(current.startsAt);
    const { offShift } = await this.inSlot(slot, input.offShiftConfirmed, async (tx) => {
      const status = timeChanged ? await this.recall.rescheduled(tx, { id, patientId: current.patient.id, startsAt }, userId) : undefined;
      // Durum bu arada değiştiyse taşıma yapılmaz.
      const done = await tx
        .update(appointments)
        .set({ doctorId, startsAt, endsAt, ...(status && { status }), updatedAt: new Date() })
        .where(and(eq(appointments.id, id), inArray(appointments.status, [...MOVABLE_STATUSES])))
        .returning({ id: appointments.id });
      if (!done.length) throw new ConflictException('Randevu bu sırada değişti; sayfayı yenileyin.');
      return id;
    });
    const view = await this.getById(id);
    await this.accessLog.log({
      userId,
      patientId: view.patient.id,
      action: 'randevu:tasi',
      detail: `${span(current)} ${current.doctor.name} → ${span(view)} ${view.doctor.name}`,
    });
    if (offShift) await this.logOffShift(view, userId);
    if (doctorId !== userId) {
      await this.notifications.notify(doctorId, {
        kind: 'YENI_RANDEVU',
        title: 'Randevu taşındı',
        body: `${view.patient.name} · ${when(view.startsAt)}`,
        link: `hastalar/${view.patient.id}`,
      });
    }
    return view;
  }

  /** Kimin onayladığı: kaydı yazan kullanıcı. */
  private logOffShift(a: AppointmentView, userId: string) {
    return this.accessLog.log({ userId, patientId: a.patient.id, action: 'randevu:mesai-disi', detail: `${span(a)} ${a.doctor.name}` });
  }

  async changeStatus(id: string, input: StatusChangeInput, userId: string): Promise<AppointmentView> {
    const current = await this.getById(id);
    if (!APPOINTMENT_TRANSITIONS[current.status].includes(input.status)) {
      throw new BadRequestException(`"${current.status}" durumundaki randevu "${input.status}" yapılamaz.`);
    }
    if (input.status === 'IPTAL' && !input.cancelReason) {
      throw new BadRequestException('İptal nedeni yazılmalı.');
    }
    const change = (db: Database | Tx) =>
      db
        .update(appointments)
        .set({ status: input.status, cancelReason: input.status === 'IPTAL' ? input.cancelReason : null })
        .where(eq(appointments.id, id));
    if (INACTIVE.includes(current.status) && !INACTIVE.includes(input.status)) {
      // Boşalan saat dolmuş olabilir: yeniden açarken de çift kayıt olmaz.
      const slot = { doctorId: current.doctor.id, unitId: current.unit?.id ?? null, startsAt: new Date(current.startsAt), endsAt: new Date(current.endsAt), exceptId: id };
      await this.db.transaction(async (tx) => {
        await this.lockAndCheckOverlap(tx, slot);
        await change(tx);
      });
    } else {
      await change(this.db);
    }
    await this.accessLog.log({ userId, patientId: current.patient.id, action: `randevu:${input.status.toLowerCase()}` });
    // 2.6: hasta geldiğinde hekim telefonundan öğrenir
    if (current.doctor.id !== userId && (input.status === 'GELDI' || input.status === 'IPTAL')) {
      await this.notifications.notify(current.doctor.id, input.status === 'GELDI'
        ? { kind: 'HASTA_GELDI', title: 'Hastanız geldi', body: `${current.patient.name} · ${when(current.startsAt)} randevusu${current.unit ? ` · ${current.unit.name}` : ''}`, link: `hastalar/${current.patient.id}` }
        : { kind: 'RANDEVU_IPTAL', title: 'Randevu iptal edildi', body: `${current.patient.name} · ${when(current.startsAt)} · ${input.cancelReason}`, link: 'takvim' });
    }
    return this.getById(id);
  }

  async getById(id: string): Promise<AppointmentView> {
    const [r] = await this.baseQuery().where(eq(appointments.id, id));
    if (!r) throw new NotFoundException('Randevu bulunamadı.');
    return this.toView(r);
  }

  async today(userId: string, now = new Date()): Promise<DashboardToday> {
    const date = clinicToday(now);
    const list = await this.listDay(date, userId);
    const counts = Object.fromEntries(APPOINTMENT_STATUSES.map((s) => [s, 0])) as DashboardToday['counts'];
    for (const a of list) counts[a.status]++;
    counts.total = list.length;

    const allUnits = await this.db.select({ id: units.id, name: units.name }).from(units).where(eq(units.active, true)).orderBy(asc(units.name));
    const nowIso = now.toISOString();
    const active = list.filter((a) => a.status === 'ODADA' || (a.startsAt <= nowIso && a.endsAt > nowIso && !INACTIVE.includes(a.status) && a.status !== 'TAMAMLANDI'));
    return {
      date,
      counts,
      units: allUnits.map((u) => {
        const a = active.find((x) => x.unit?.id === u.id);
        return { id: u.id, name: u.name, busyWith: a ? a.patient.name : null, until: a ? a.endsAt : null };
      }),
      upcoming: list.filter((a) => (a.status === 'PLANLANDI' || a.status === 'ONAYLANDI') && a.endsAt > nowIso).slice(0, 8),
      waiting: list.filter((a) => a.status === 'GELDI'),
    };
  }

  /** Kontrol ve yazma aynı işlemde: aynı hekim ya da ünite eşzamanlı iki kayıt giremez. */
  private async inSlot(slot: Slot, allowOffShift: boolean, write: (tx: Tx) => Promise<string>): Promise<{ id: string; offShift: boolean }> {
    return this.db.transaction(async (tx) => {
      await this.lockAndCheckOverlap(tx, slot);
      const offShift = !(await this.isInShift(tx, slot.doctorId, slot.startsAt, slot.endsAt));
      if (offShift && !allowOffShift) {
        throw new BadRequestException({
          message: 'Seçilen saat hekimin vardiyası dışında.',
          fields: [{ field: 'offShift', message: 'Mesai dışı randevu onay gerektirir.' }],
        });
      }
      return { id: await write(tx), offShift };
    });
  }

  private async lockAndCheckOverlap(tx: Tx, slot: Slot): Promise<void> {
    // Sıralı kilit: iki istek birbirini beklemede bırakmaz.
    for (const key of [`doctor:${slot.doctorId}`, ...(slot.unitId ? [`unit:${slot.unitId}`] : [])].sort()) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
    }
    await this.assertNoOverlap(tx, 'doctor', slot.doctorId, slot.startsAt, slot.endsAt, slot.exceptId);
    if (slot.unitId) await this.assertNoOverlap(tx, 'unit', slot.unitId, slot.startsAt, slot.endsAt, slot.exceptId);
  }

  private async isInShift(tx: Tx, doctorId: string, startsAt: Date, endsAt: Date): Promise<boolean> {
    const s = toClinicLocal(startsAt);
    const e = toClinicLocal(new Date(endsAt.getTime() - 1));
    if (s.date !== e.date) throw new BadRequestException('Randevu gece yarısını geçemez.');
    const covering = await tx
      .select({ id: shifts.id })
      .from(shifts)
      .where(
        and(
          eq(shifts.userId, doctorId),
          eq(shifts.weekday, s.weekday),
          sql`${shifts.startsAt} <= ${s.time}::time`,
          // 24:00 vardiya sonu '00:00' olarak tutulursa günün sonu sayılır
          sql`(${shifts.endsAt} >= ${e.time}::time or ${shifts.endsAt} = '00:00'::time)`,
        ),
      )
      .limit(1);
    return covering.length > 0;
  }

  private async assertNoOverlap(tx: Tx, kind: 'doctor' | 'unit', id: string, startsAt: Date, endsAt: Date, exceptId?: string) {
    const col = kind === 'doctor' ? appointments.doctorId : appointments.unitId;
    const clash = await tx
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(col, id),
          notInArray(appointments.status, [...INACTIVE]),
          lt(appointments.startsAt, endsAt),
          gt(appointments.endsAt, startsAt),
          exceptId ? ne(appointments.id, exceptId) : undefined,
        ),
      )
      .limit(1);
    if (clash.length) {
      throw new ConflictException(kind === 'doctor' ? 'Hekimin bu saatte başka randevusu var.' : 'Ünit bu saatte dolu.');
    }
  }
}

