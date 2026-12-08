import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  hasPermission,
  isDoctorRole,
  STAGE_DELAY_DAYS,
  type DelayedTreatment,
  type PatientProgress,
  type PlanProgressItem,
  type Role,
  type SessionStatus,
  type SessionView,
} from '@dentclub/shared';
import { and, desc, eq, gt, inArray, ne, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { ConsentsService } from '../consents/consents.service';
import { NotificationsService } from '../mobile/notifications.service';
import { Database, DB } from '../db/db.module';
import { appointments, patients, planItems, planOptions, sessionItems, treatmentPlans, treatmentSessions, users } from '../db/schema';
import { StockService } from '../stock/stock.service';
import type { SessionParsed } from './sessions.schema';

const doctor = alias(users, 'doctor');
const enterer = alias(users, 'enterer');
const approver = alias(users, 'approver');
const DAY = 86_400_000;

@Injectable()
export class SessionsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
    private readonly consents: ConsentsService,
    private readonly notifications: NotificationsService,
    private readonly stock: StockService,
  ) {}

  async list(patientId: string, user: AuthUser): Promise<SessionView[]> {
    await this.patient(patientId);
    const list = await this.views(eq(treatmentSessions.patientId, patientId), user);
    await this.accessLog.log({ userId: user.id, patientId, action: 'seans:listele' });
    return list;
  }

  private async views(where: SQL, user: AuthUser): Promise<SessionView[]> {
    const rows = await this.db
      .select({ s: treatmentSessions, doctorName: doctor.fullName, by: enterer.fullName, ok: approver.fullName })
      .from(treatmentSessions)
      .innerJoin(doctor, eq(doctor.id, treatmentSessions.doctorId))
      .innerJoin(enterer, eq(enterer.id, treatmentSessions.enteredById))
      .leftJoin(approver, eq(approver.id, treatmentSessions.approvedById))
      .where(where)
      .orderBy(desc(treatmentSessions.date), desc(treatmentSessions.createdAt));
    const items = rows.length
      ? await this.db
          .select({ si: sessionItems, tooth: planItems.tooth, name: planItems.name })
          .from(sessionItems)
          .innerJoin(planItems, eq(planItems.id, sessionItems.planItemId))
          .where(inArray(sessionItems.sessionId, rows.map((r) => r.s.id)))
      : [];
    const seeNote = hasPermission(user.role as Role, 'memnuniyet:oku');
    return rows.map(({ s, doctorName, by, ok }) => ({
      id: s.id, patientId: s.patientId, doctor: { id: s.doctorId, name: doctorName }, date: s.date, durationMin: s.durationMin, note: s.note,
      status: s.status as SessionStatus, enteredBy: by, approvedBy: ok, approvedAt: s.approvedAt?.toISOString() ?? null, createdAt: s.createdAt.toISOString(),
      items: items.filter((i) => i.si.sessionId === s.id).map(({ si, tooth, name }) => ({ id: si.id, planItemId: si.planItemId, tooth, name, completed: si.completed, material: si.material, lot: si.lot, stockLotId: si.stockLotId, note: si.note })),
      ...(seeNote ? { satisfactionNote: s.satisfactionNote } : {}),
    }));
  }

  /**
   * Seans kaydı. Yalnız onaylı planın seçilen seçeneğindeki kalemler işaretlenebilir (plan dışı işlem → plan revize).
   * Onamı eksik kalem varsa 409 döner; kullanıcı uyarıyı görüp ackMissingConsent ile devam edebilir.
   */
  async create(patientId: string, input: SessionParsed, user: AuthUser): Promise<SessionView> {
    await this.patient(patientId);
    const role = user.role as Role;
    const canApprove = hasPermission(role, 'seans:onayla');
    if (input.approve && !canApprove) throw new ForbiddenException('Seansı yalnız hekim onaylar.');
    if (input.satisfactionNote && !hasPermission(role, 'memnuniyet:oku')) throw new ForbiddenException('Memnuniyet notunu yalnız hekim yazar.');
    const [d] = await this.db.select({ id: users.id, role: users.role }).from(users).where(and(eq(users.id, input.doctorId), eq(users.active, true)));
    if (!d || !isDoctorRole(d.role)) throw new BadRequestException('Seansın hekimi geçerli değil.');
    const ids = [...new Set(input.items.map((i) => i.planItemId))];
    if (ids.length !== input.items.length) throw new BadRequestException('Aynı kalem iki kez seçildi.');
    const valid = await this.db
      .select({ id: planItems.id })
      .from(planItems)
      .innerJoin(planOptions, eq(planOptions.id, planItems.optionId))
      .innerJoin(treatmentPlans, and(eq(treatmentPlans.id, planOptions.planId), eq(treatmentPlans.chosenOptionId, planOptions.id)))
      .where(and(inArray(planItems.id, ids), eq(treatmentPlans.patientId, patientId), eq(treatmentPlans.status, 'ONAYLANDI')));
    if (valid.length !== ids.length) {
      throw new BadRequestException('Yalnız hastanın onaylı planındaki kalemler işaretlenebilir. Plan dışı işlem için önce planı revize edin.');
    }
    const status = await this.consents.status(patientId);
    const missing = status.missing.filter((m) => ids.includes(m.planItemId));
    if ((missing.length || !status.general) && !input.ackMissingConsent) {
      const what = [!status.general && 'genel onam', ...missing.map((m) => `${m.tooth ?? ''} ${m.name}`.trim())].filter(Boolean).join(', ');
      throw new ConflictException(`Onam eksik: ${what}. İşleme başlamadan imzalatın ya da uyarıyı onaylayarak devam edin.`);
    }
    // DENT-18: seçilen ya da okutulan lot stoktan düşer; malzeme ve seri/lot alanı stoktan doldurulur
    const uses = await this.stock.resolveSessionLots(input.items);
    const rowsIn = input.items.map((i, index) => {
      const u = uses.find((x) => x.index === index);
      return u ? { ...i, material: i.material ?? u.material, lot: u.lot || i.lot, stockLotId: u.lotId } : { ...i, stockLotId: null };
    });
    const approve = input.approve || false;
    const id = await this.db.transaction(async (tx) => {
      const [s] = await tx
        .insert(treatmentSessions)
        .values({
          patientId, doctorId: d.id, appointmentId: input.appointmentId, date: input.date, durationMin: input.durationMin, note: input.note,
          status: approve ? 'ONAYLANDI' : 'BEKLIYOR', satisfactionNote: input.satisfactionNote, enteredById: user.id,
          approvedById: approve ? user.id : null, approvedAt: approve ? new Date() : null,
        })
        .returning({ id: treatmentSessions.id });
      const ins = await tx.insert(sessionItems).values(rowsIn.map((i) => ({ sessionId: s.id, ...i }))).returning({ id: sessionItems.id, planItemId: sessionItems.planItemId });
      await this.stock.useInSession(tx, uses.map((u) => ({ ...u, sessionItemId: ins.find((x) => x.planItemId === rowsIn[u.index].planItemId)!.id })), patientId, user.id);
      return s.id;
    });
    await this.stock.afterSession(uses.map((u) => u.itemId));
    await this.accessLog.log({ userId: user.id, patientId, action: 'seans:ekle', detail: `${ids.length} kalem${missing.length || !status.general ? ' · onam uyarısı onaylandı' : ''}` });
    if (!approve && d.id !== user.id) {
      const [p] = await this.db.select({ f: patients.firstName, l: patients.lastName }).from(patients).where(eq(patients.id, patientId));
      await this.notifications.notify(d.id, { kind: 'SEANS_ONAY', title: 'Seans onayınızı bekliyor', body: `${p.f} ${p.l} · ${ids.length} işlem · giren: ${user.fullName ?? 'asistan'}`, link: `hastalar/${patientId}/seans` });
    }
    return (await this.list(patientId, user)).find((s) => s.id === id)!;
  }

  async approve(id: string, satisfactionNote: string | null, user: AuthUser): Promise<SessionView> {
    const [s] = await this.db.select().from(treatmentSessions).where(eq(treatmentSessions.id, id));
    if (!s) throw new NotFoundException('Seans bulunamadı.');
    if (s.status === 'ONAYLANDI') throw new ConflictException('Seans zaten onaylı.');
    await this.db
      .update(treatmentSessions)
      .set({ status: 'ONAYLANDI', approvedById: user.id, approvedAt: new Date(), satisfactionNote: satisfactionNote ?? s.satisfactionNote })
      .where(eq(treatmentSessions.id, id));
    await this.accessLog.log({ userId: user.id, patientId: s.patientId, action: 'seans:onayla' });
    return (await this.list(s.patientId, user)).find((x) => x.id === id)!;
  }

  /** Onaylı planların ilerlemesi. Plan revize edilse de aynı plan kökünde işlem + diş eşleşir. */
  async progress(patientId: string): Promise<PatientProgress> {
    await this.patient(patientId);
    const items = await this.progressItems([patientId]);
    const delays = await this.delays([patientId]);
    const d = delays[0];
    const clean = (items as (PlanProgressItem & { _patient?: string; _decided?: unknown })[]).map(({ _patient: _p, _decided: _d, ...r }) => r);
    return { items: clean, delay: d ? { planId: d.planId, planTitle: d.planTitle, stage: d.stage, days: d.days } : null };
  }

  /** Aşamalı tedavide sıradaki adımı gecikenler (≥2 aşamalı onaylı plan, son işlemden beri STAGE_DELAY_DAYS gün, ileri randevu yok). */
  async delayed(user: AuthUser): Promise<DelayedTreatment[]> {
    const list = await this.delays();
    await this.accessLog.log({ userId: user.id, action: 'seans:geciken-liste' });
    return list;
  }

  private async progressItems(patientIds?: string[]): Promise<PlanProgressItem[]> {
    const rows = await this.db
      .select({
        id: planItems.id, planId: treatmentPlans.id, rootId: treatmentPlans.rootId, title: treatmentPlans.title, decidedAt: treatmentPlans.decidedAt, patientId: treatmentPlans.patientId,
        tooth: planItems.tooth, name: planItems.name, priceItemId: planItems.priceItemId, stage: planItems.stage, sessions: planItems.sessions,
      })
      .from(planItems)
      .innerJoin(planOptions, eq(planOptions.id, planItems.optionId))
      .innerJoin(treatmentPlans, and(eq(treatmentPlans.id, planOptions.planId), eq(treatmentPlans.chosenOptionId, planOptions.id)))
      .where(and(eq(treatmentPlans.status, 'ONAYLANDI'), patientIds ? inArray(treatmentPlans.patientId, patientIds) : undefined));
    if (!rows.length) return [];
    // aynı plan kökündeki tüm sürümlerin kalemlerine yapılmış onaylı seanslar
    const done = await this.db
      .select({ rootId: treatmentPlans.rootId, priceItemId: planItems.priceItemId, name: planItems.name, tooth: planItems.tooth, completed: sessionItems.completed, date: treatmentSessions.date })
      .from(sessionItems)
      .innerJoin(treatmentSessions, and(eq(treatmentSessions.id, sessionItems.sessionId), eq(treatmentSessions.status, 'ONAYLANDI')))
      .innerJoin(planItems, eq(planItems.id, sessionItems.planItemId))
      .innerJoin(planOptions, eq(planOptions.id, planItems.optionId))
      .innerJoin(treatmentPlans, eq(treatmentPlans.id, planOptions.planId))
      .where(inArray(treatmentPlans.rootId, [...new Set(rows.map((r) => r.rootId))]));
    const same = (r: (typeof rows)[number], x: (typeof done)[number]) => x.rootId === r.rootId && (x.priceItemId ?? x.name) === (r.priceItemId ?? r.name) && x.tooth === r.tooth;
    return rows
      .map((r) => {
        const mine = done.filter((x) => same(r, x));
        return {
          planItemId: r.id, planId: r.planId, planTitle: r.title, tooth: r.tooth, name: r.name, stage: r.stage,
          sessionsPlanned: r.sessions, sessionsDone: mine.length, completed: mine.some((x) => x.completed),
          lastAt: mine.map((x) => x.date).sort().at(-1) ?? null,
          _patient: r.patientId, _decided: r.decidedAt,
        };
      })
      .sort((a, b) => a.planTitle.localeCompare(b.planTitle, 'tr') || a.stage - b.stage) as PlanProgressItem[];
  }

  private async delays(patientIds?: string[]): Promise<DelayedTreatment[]> {
    const items = (await this.progressItems(patientIds)) as (PlanProgressItem & { _patient: string; _decided: Date | null })[];
    const byPlan = new Map<string, typeof items>();
    for (const i of items) byPlan.set(i.planId, [...(byPlan.get(i.planId) ?? []), i]);
    const out: DelayedTreatment[] = [];
    const now = Date.now();
    for (const [planId, its] of byPlan) {
      if (new Set(its.map((i) => i.stage)).size < 2) continue;
      const open = its.filter((i) => !i.completed);
      if (!open.length) continue;
      const stage = Math.min(...open.map((i) => i.stage));
      const lastIso = its.map((i) => i.lastAt).filter(Boolean).sort().at(-1) ?? null;
      const since = lastIso ? new Date(`${lastIso}T00:00:00+03:00`).getTime() : its[0]._decided?.getTime() ?? now;
      const days = Math.floor((now - since) / DAY);
      if (days < STAGE_DELAY_DAYS) continue;
      const pid = its[0]._patient;
      const [future] = await this.db
        .select({ id: appointments.id })
        .from(appointments)
        .where(and(eq(appointments.patientId, pid), gt(appointments.startsAt, new Date()), ne(appointments.status, 'IPTAL')))
        .limit(1);
      if (future) continue;
      const [p] = await this.db.select({ f: patients.firstName, l: patients.lastName, phone: patients.phone }).from(patients).where(eq(patients.id, pid));
      out.push({
        patient: { id: pid, name: `${p.f} ${p.l}`, phone: p.phone }, planId, planTitle: its[0].planTitle, stage,
        nextItems: open.filter((i) => i.stage === stage).map((i) => `${i.tooth ?? ''} ${i.name}`.trim()), lastAt: lastIso, days,
      });
    }
    return out.sort((a, b) => b.days - a.days);
  }

  private async patient(id: string) {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, id));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
  }
}

