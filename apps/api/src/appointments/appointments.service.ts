import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  APPOINTMENT_STATUSES,
  APPOINTMENT_TRANSITIONS,
  type AppointmentView,
  type DashboardToday,
} from '@dentclub/shared';
import { and, asc, desc, eq, gt, gte, lt, ne, notInArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { AccessLogService } from '../common/access-log.service';
import { clinicDayRange, clinicToday, toClinicLocal } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { NotificationsService } from '../mobile/notifications.service';
import { appointments, patients, procedureTypes, shifts, units, users } from '../db/schema';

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
});
export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;

export const statusChangeSchema = z.object({
  status: z.enum(APPOINTMENT_STATUSES),
  cancelReason: z.string().trim().max(500).optional(),
});
export type StatusChangeInput = z.infer<typeof statusChangeSchema>;

/** Takvimde yer tutmayan durumlar. */
const INACTIVE = ['IPTAL', 'GELMEDI'] as const;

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

@Injectable()
export class AppointmentsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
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

  async create(input: CreateAppointmentInput, userId: string): Promise<AppointmentView> {
    const startsAt = new Date(input.startsAt);
    let duration = input.durationMin;
    if (!duration && input.procedureTypeId) {
      const [p] = await this.db.select().from(procedureTypes).where(eq(procedureTypes.id, input.procedureTypeId));
      duration = p?.defaultDurationMin;
    }
    const endsAt = new Date(startsAt.getTime() + (duration ?? 60) * 60_000);

    // Acil hasta vardiya ve çakışma kontrolünü uyarıyla geçebilir (1.6: gün içinde araya alınır).
    if (!input.isEmergency) {
      await this.assertInShift(input.doctorId, startsAt, endsAt);
      await this.assertNoOverlap('doctor', input.doctorId, startsAt, endsAt);
      if (input.unitId) await this.assertNoOverlap('unit', input.unitId, startsAt, endsAt);
    }

    const [a] = await this.db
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
    await this.accessLog.log({ userId, patientId: input.patientId, action: 'randevu:olustur' });
    const view = await this.getById(a.id);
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

  async changeStatus(id: string, input: StatusChangeInput, userId: string): Promise<AppointmentView> {
    const current = await this.getById(id);
    if (!APPOINTMENT_TRANSITIONS[current.status].includes(input.status)) {
      throw new BadRequestException(`"${current.status}" durumundaki randevu "${input.status}" yapılamaz.`);
    }
    if (input.status === 'IPTAL' && !input.cancelReason) {
      throw new BadRequestException('İptal nedeni yazılmalı.');
    }
    await this.db
      .update(appointments)
      .set({ status: input.status, cancelReason: input.status === 'IPTAL' ? input.cancelReason : null })
      .where(eq(appointments.id, id));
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
    const active = list.filter((a) => a.status === 'ODADA' || (a.startsAt <= nowIso && a.endsAt > nowIso && !INACTIVE.includes(a.status as never) && a.status !== 'TAMAMLANDI'));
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

  private async assertInShift(doctorId: string, startsAt: Date, endsAt: Date): Promise<void> {
    const s = toClinicLocal(startsAt);
    const e = toClinicLocal(new Date(endsAt.getTime() - 1));
    if (s.date !== e.date) throw new BadRequestException('Randevu gece yarısını geçemez.');
    const covering = await this.db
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
    if (!covering.length) {
      throw new BadRequestException('Seçilen saat hekimin vardiyası dışında.');
    }
  }

  private async assertNoOverlap(kind: 'doctor' | 'unit', id: string, startsAt: Date, endsAt: Date, exceptId?: string) {
    const col = kind === 'doctor' ? appointments.doctorId : appointments.unitId;
    const clash = await this.db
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

