import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  isDoctorRole,
  LAB_STATUS_LABELS,
  LAB_TRANSITIONS,
  labFittingWindow,
  labLateDays,
  type LabOrderQuery,
  type LabOrderView,
  type LabStatus,
  type LabView,
} from '@dentclub/shared';
import { and, asc, desc, eq, inArray, lt, notInArray, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { clinicToday } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { laboratories, labOrderEvents, labOrders, patients, planItems, planOptions, treatmentPlans, users } from '../db/schema';
import type { LabOrderParsed, LabOrderUpdateParsed, LabParsed, LabStatusParsed } from './lab.schema';

const doctor = alias(users, 'doctor');
const creator = alias(users, 'creator');
const CLOSED: LabStatus[] = ['TAKILDI', 'IPTAL'];

@Injectable()
export class LabService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
  ) {}

  async labs(all = false): Promise<LabView[]> {
    const rows = await this.db.select().from(laboratories).where(all ? undefined : eq(laboratories.active, true)).orderBy(asc(laboratories.name));
    return rows.map(({ id, name, phone, contact, note, active }) => ({ id, name, phone, contact, note, active }));
  }

  async saveLab(input: LabParsed, id?: string): Promise<LabView> {
    const [dupe] = await this.db.select({ id: laboratories.id }).from(laboratories).where(eq(laboratories.name, input.name));
    if (dupe && dupe.id !== id) throw new ConflictException('Bu adla bir laboratuvar var.');
    const [r] = id
      ? await this.db.update(laboratories).set(input).where(eq(laboratories.id, id)).returning()
      : await this.db.insert(laboratories).values(input).returning();
    if (!r) throw new NotFoundException('Laboratuvar bulunamadı.');
    return { id: r.id, name: r.name, phone: r.phone, contact: r.contact, note: r.note, active: r.active };
  }

  async orders(q: LabOrderQuery, user: AuthUser): Promise<LabOrderView[]> {
    const today = clinicToday();
    const where: (SQL | undefined)[] = [
      q.labId ? eq(labOrders.labId, q.labId) : undefined,
      q.patientId ? eq(labOrders.patientId, q.patientId) : undefined,
      q.view === 'acik' ? notInArray(labOrders.status, CLOSED) : undefined,
      q.view === 'geciken' ? and(eq(labOrders.status, 'LABDA'), lt(labOrders.dueDate, today)) : undefined,
    ];
    const list = await this.views(and(...where));
    await this.accessLog.log({ userId: user.id, patientId: q.patientId ?? null, action: 'lab:listele', detail: q.view });
    return list;
  }

  async alerts(user: AuthUser): Promise<LabOrderView[]> {
    const own = user.role === 'HEKIM' || user.role === 'GECE_HEKIMI';
    return this.views(and(eq(labOrders.status, 'LABDA'), lt(labOrders.dueDate, clinicToday()), own ? eq(labOrders.doctorId, user.id) : undefined));
  }

  async order(id: string, user: AuthUser): Promise<LabOrderView> {
    const [o] = await this.views(eq(labOrders.id, id), true);
    if (!o) throw new NotFoundException('İş emri bulunamadı.');
    await this.accessLog.log({ userId: user.id, patientId: o.patient.id, action: 'lab:goruntule', detail: `#${o.no}` });
    return o;
  }

  async create(input: LabOrderParsed, user: AuthUser): Promise<LabOrderView> {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, input.patientId));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
    const [d] = await this.db.select({ role: users.role }).from(users).where(and(eq(users.id, input.doctorId), eq(users.active, true)));
    if (!d || !isDoctorRole(d.role)) throw new BadRequestException('İşin hekimi geçerli değil.');
    await this.activeLab(input.labId);
    if (input.planItemId) {
      const [it] = await this.db
        .select({ id: planItems.id })
        .from(planItems)
        .innerJoin(planOptions, eq(planOptions.id, planItems.optionId))
        .innerJoin(treatmentPlans, eq(treatmentPlans.id, planOptions.planId))
        .where(and(eq(planItems.id, input.planItemId), eq(treatmentPlans.patientId, input.patientId)));
      if (!it) throw new BadRequestException('Plan kalemi bu hastaya ait değil.');
    }
    const { sendNow, ...rest } = input;
    const today = clinicToday();
    if (input.dueDate < today) throw new BadRequestException('Teslim tarihi geçmişte olamaz.');
    const status: LabStatus = sendNow ? 'LABDA' : 'HAZIRLANIYOR';
    const id = await this.db.transaction(async (tx) => {
      const [o] = await tx.insert(labOrders).values({ ...rest, status, sentAt: sendNow ? today : null, createdById: user.id }).returning({ id: labOrders.id });
      await tx.insert(labOrderEvents).values({ orderId: o.id, status, userId: user.id, note: null });
      return o.id;
    });
    await this.accessLog.log({ userId: user.id, patientId: input.patientId, action: 'lab:olustur', detail: input.workType });
    return this.order(id, user);
  }

  async update(id: string, input: LabOrderUpdateParsed, user: AuthUser): Promise<LabOrderView> {
    const o = await this.row(id);
    if (CLOSED.includes(o.status as LabStatus)) throw new ConflictException('Biten ya da iptal edilen iş değiştirilemez.');
    if (input.labId && input.labId !== o.labId) {
      if (!isDoctorRole(user.role)) throw new ForbiddenException('Laboratuvarı hekim seçer.');
      if (o.status !== 'HAZIRLANIYOR') throw new ConflictException('Laba gönderilmiş işin laboratuvarı değiştirilemez.');
      await this.activeLab(input.labId);
    }
    await this.db.update(labOrders).set(input).where(eq(labOrders.id, id));
    await this.accessLog.log({ userId: user.id, patientId: o.patientId, action: 'lab:guncelle', detail: `#${o.no}` });
    return this.order(id, user);
  }

  async setStatus(id: string, input: LabStatusParsed, user: AuthUser): Promise<LabOrderView> {
    const o = await this.row(id);
    const from = o.status as LabStatus;
    if (!LAB_TRANSITIONS[from].includes(input.status)) {
      throw new ConflictException(`"${LAB_STATUS_LABELS[from]}" durumundaki iş "${LAB_STATUS_LABELS[input.status]}" yapılamaz.`);
    }
    const today = clinicToday();
    const patch: Partial<typeof labOrders.$inferInsert> = { status: input.status };
    if (input.status === 'LABDA') {
      patch.sentAt = today;
      patch.deliveredAt = null;
      if (input.dueDate) {
        if (input.dueDate < today) throw new BadRequestException('Teslim tarihi geçmişte olamaz.');
        patch.dueDate = input.dueDate;
      } else if (from !== 'HAZIRLANIYOR') throw new BadRequestException('Laba geri gönderirken yeni teslim tarihi girilmeli.');
    }
    if (input.status === 'GELDI') patch.deliveredAt = today;
    await this.db.transaction(async (tx) => {
      await tx.update(labOrders).set(patch).where(eq(labOrders.id, id));
      await tx.insert(labOrderEvents).values({ orderId: id, status: input.status, note: input.note, userId: user.id });
    });
    await this.accessLog.log({ userId: user.id, patientId: o.patientId, action: 'lab:durum', detail: `#${o.no} ${from} → ${input.status}` });
    return this.order(id, user);
  }

  private async row(id: string) {
    const [o] = await this.db.select().from(labOrders).where(eq(labOrders.id, id));
    if (!o) throw new NotFoundException('İş emri bulunamadı.');
    return o;
  }

  private async activeLab(id: string) {
    const [l] = await this.db.select({ id: laboratories.id }).from(laboratories).where(and(eq(laboratories.id, id), eq(laboratories.active, true)));
    if (!l) throw new BadRequestException('Laboratuvar geçerli değil.');
  }

  private async views(where: SQL | undefined, withEvents = false): Promise<LabOrderView[]> {
    const rows = await this.db
      .select({ o: labOrders, labName: laboratories.name, doctorName: doctor.fullName, by: creator.fullName, f: patients.firstName, l: patients.lastName })
      .from(labOrders)
      .innerJoin(laboratories, eq(laboratories.id, labOrders.labId))
      .innerJoin(doctor, eq(doctor.id, labOrders.doctorId))
      .innerJoin(creator, eq(creator.id, labOrders.createdById))
      .innerJoin(patients, eq(patients.id, labOrders.patientId))
      .where(where)
      .orderBy(asc(labOrders.dueDate), desc(labOrders.no))
      .limit(500);
    const events = withEvents && rows.length
      ? await this.db
          .select({ e: labOrderEvents, by: users.fullName })
          .from(labOrderEvents)
          .innerJoin(users, eq(users.id, labOrderEvents.userId))
          .where(inArray(labOrderEvents.orderId, rows.map((r) => r.o.id)))
          .orderBy(asc(labOrderEvents.at))
      : [];
    const today = clinicToday();
    return rows.map(({ o, labName, doctorName, by, f, l }) => {
      const status = o.status as LabStatus;
      return {
        id: o.id, no: o.no, patient: { id: o.patientId, name: `${f} ${l}` }, doctor: { id: o.doctorId, name: doctorName }, lab: { id: o.labId, name: labName },
        planItemId: o.planItemId, workType: o.workType, teeth: o.teeth, shade: o.shade, note: o.note, status,
        sentAt: o.sentAt, dueDate: o.dueDate, deliveredAt: o.deliveredAt, costKurus: o.costKurus,
        fitting: CLOSED.includes(status) ? null : labFittingWindow(o.dueDate), lateDays: labLateDays({ status, dueDate: o.dueDate }, today),
        createdBy: by, createdAt: o.createdAt.toISOString(),
        events: events.filter((x) => x.e.orderId === o.id).map(({ e, by: b }) => ({ at: e.at.toISOString(), status: e.status as LabStatus, note: e.note, by: b })),
      };
    });
  }
}
