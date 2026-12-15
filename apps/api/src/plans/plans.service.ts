import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  discountOf,
  hasPermission,
  isDoctorRole,
  type DiscountType,
  type PlanOptionView,
  type PlanStatus,
  type PlanSummary,
  type PlanView,
  type PriceItem,
  type RejectReason,
  type Role,
} from '@dentclub/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { examinations, patients, paymentPlans, planItems, planOptions, priceItems, treatmentPlans, users } from '../db/schema';
import type { PlanParsed, PriceItemParsed, RejectParsed } from './plans.schema';

const doctor = alias(users, 'doctor');
const decider = alias(users, 'decider');
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

@Injectable()
export class PlansService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
  ) {}

  // ── Fiyat listesi ───────────────────────────────────────────────────

  async priceList(includeInactive = false): Promise<PriceItem[]> {
    const rows = await this.db
      .select()
      .from(priceItems)
      .where(includeInactive ? undefined : eq(priceItems.active, true))
      .orderBy(asc(priceItems.category), asc(priceItems.name));
    return rows.map((r) => ({ id: r.id, name: r.name, category: r.category, priceKurus: r.priceKurus, perTooth: r.perTooth, active: r.active }));
  }

  async savePriceItem(input: PriceItemParsed, user: AuthUser, id?: string): Promise<PriceItem> {
    const [dupe] = await this.db
      .select({ id: priceItems.id })
      .from(priceItems)
      .where(and(sql`lower(${priceItems.name}) = lower(${input.name})`, id ? sql`${priceItems.id} <> ${id}` : undefined));
    if (dupe) throw new ConflictException('Bu adla bir işlem zaten var.');
    let savedId = id;
    if (id) {
      const r = await this.db.update(priceItems).set(input).where(eq(priceItems.id, id)).returning({ id: priceItems.id });
      if (!r.length) throw new NotFoundException('İşlem bulunamadı.');
    } else {
      [{ id: savedId }] = await this.db.insert(priceItems).values(input).returning({ id: priceItems.id });
    }
    await this.accessLog.log({ userId: user.id, action: id ? 'fiyat:guncelle' : 'fiyat:ekle', detail: `${input.name} ${input.priceKurus / 100} TL` });
    return (await this.priceList(true)).find((p) => p.id === savedId)!;
  }

  // ── Planlar ─────────────────────────────────────────────────────────

  async listForPatient(patientId: string, user: AuthUser): Promise<PlanSummary[]> {
    await this.assertPatient(patientId);
    const list = await this.summaries(eq(treatmentPlans.patientId, patientId));
    await this.accessLog.log({ userId: user.id, patientId, action: 'plan:listele' });
    return list;
  }

  /** Tüm planlar (Tedavi Planları sayfası). Revize edilmiş eski sürümler listelenmez. */
  async listAll(status: PlanStatus | undefined, user: AuthUser): Promise<PlanSummary[]> {
    const where = and(sql`${treatmentPlans.status} <> 'REVIZE'`, status ? eq(treatmentPlans.status, status) : undefined);
    const list = await this.summaries(where, 200);
    await this.accessLog.log({ userId: user.id, action: 'plan:listele', detail: status ?? 'tumu' });
    return list;
  }

  /** Kampanya listesi: fiyat nedeniyle reddedilen son sürümler. */
  async campaign(user: AuthUser): Promise<PlanSummary[]> {
    const list = await this.summaries(and(eq(treatmentPlans.status, 'REDDEDILDI'), eq(treatmentPlans.rejectReason, 'FIYAT')), 200);
    await this.accessLog.log({ userId: user.id, action: 'plan:kampanya-listesi' });
    return list;
  }

  async get(id: string, user: AuthUser): Promise<PlanView> {
    const view = await this.view(id);
    await this.accessLog.log({ userId: user.id, patientId: view.patient.id, action: 'plan:goruntule', detail: `v${view.version}` });
    return view;
  }

  /** DENT-64: plan verilen muayeneye (hastanınsa) ya da hastanın son muayenesine bağlanır. */
  async resolveExam(patientId: string, examinationId: string | null | undefined): Promise<string | null> {
    if (examinationId === null) return null;
    if (examinationId) {
      const [e] = await this.db.select({ patientId: examinations.patientId }).from(examinations).where(eq(examinations.id, examinationId));
      if (!e || e.patientId !== patientId) throw new BadRequestException('Muayene bu hastaya ait değil.');
      return examinationId;
    }
    const [last] = await this.db.select({ id: examinations.id }).from(examinations).where(eq(examinations.patientId, patientId)).orderBy(desc(examinations.createdAt)).limit(1);
    return last?.id ?? null;
  }

  async create(patientId: string, input: PlanParsed, user: AuthUser): Promise<PlanView> {
    await this.assertPatient(patientId);
    const doctorId = await this.resolveDoctor(input.doctorId, user);
    this.assertDiscount(input, null, user);
    const examinationId = await this.resolveExam(patientId, input.examinationId);
    const id = await this.db.transaction(async (tx) => {
      const [p] = await tx
        .insert(treatmentPlans)
        .values({ rootId: sql`gen_random_uuid()`, patientId, doctorId, examinationId, title: input.title, status: 'TASLAK', discountType: input.discountType, discountValue: input.discountValue, discountNote: input.discountNote, createdById: user.id })
        .returning({ id: treatmentPlans.id });
      await tx.update(treatmentPlans).set({ rootId: p.id }).where(eq(treatmentPlans.id, p.id));
      await this.writeOptions(tx, p.id, input, user, new Map());
      return p.id;
    });
    await this.accessLog.log({ userId: user.id, patientId, action: 'plan:olustur', detail: input.title });
    return this.view(id);
  }

  /**
   * Düzenleme. Taslak ve teklif yerinde değişir.
   * Onaylı ya da reddedilmiş plan değişirse yeni sürüm açılır (eski sürüm REVIZE olur) ve yeni onay gerekir.
   */
  async update(id: string, input: PlanParsed, user: AuthUser): Promise<PlanView> {
    const [cur] = await this.db.select().from(treatmentPlans).where(eq(treatmentPlans.id, id));
    if (!cur) throw new NotFoundException('Plan bulunamadı.');
    if (cur.status === 'REVIZE') throw new ConflictException('Bu plan eski bir sürüm; son sürümü düzenleyin.');
    const doctorId = await this.resolveDoctor(input.doctorId ?? cur.doctorId, user);
    this.assertDiscount(input, cur, user);
    const oldPrices = await this.currentPrices(id);
    const newId = await this.db.transaction(async (tx) => {
      if (cur.status === 'TASLAK' || cur.status === 'TEKLIF') {
        await tx.update(treatmentPlans).set({ title: input.title, doctorId, discountType: input.discountType, discountValue: input.discountValue, discountNote: input.discountNote }).where(eq(treatmentPlans.id, id));
        await tx.delete(planOptions).where(eq(planOptions.planId, id));
        await this.writeOptions(tx, id, input, user, oldPrices);
        return id;
      }
      await tx.update(treatmentPlans).set({ status: 'REVIZE' }).where(eq(treatmentPlans.id, id));
      const [p] = await tx
        .insert(treatmentPlans)
        .values({ rootId: cur.rootId, version: cur.version + 1, patientId: cur.patientId, doctorId, examinationId: cur.examinationId, title: input.title, status: 'TEKLIF', discountType: input.discountType, discountValue: input.discountValue, discountNote: input.discountNote, createdById: user.id })
        .returning({ id: treatmentPlans.id });
      await this.writeOptions(tx, p.id, input, user, oldPrices);
      // Ödeme planı (peşinat, taksitler) yeni sürüme taşınır; ödemeler kök üzerinden sayılır.
      await tx.update(paymentPlans).set({ planId: p.id }).where(eq(paymentPlans.planId, id));
      return p.id;
    });
    await this.accessLog.log({ userId: user.id, patientId: cur.patientId, action: newId === id ? 'plan:guncelle' : 'plan:yeni-surum', detail: input.title });
    return this.view(newId);
  }

  async offer(id: string, user: AuthUser): Promise<PlanView> {
    return this.transition(id, ['TASLAK'], { status: 'TEKLIF' }, user, 'plan:teklif');
  }

  async approve(id: string, optionId: string, user: AuthUser): Promise<PlanView> {
    const [opt] = await this.db.select({ id: planOptions.id }).from(planOptions).where(and(eq(planOptions.id, optionId), eq(planOptions.planId, id)));
    if (!opt) throw new BadRequestException('Seçilen seçenek bu plana ait değil.');
    return this.transition(id, ['TASLAK', 'TEKLIF'], { status: 'ONAYLANDI', chosenOptionId: optionId, rejectReason: null, rejectNote: null, decidedAt: new Date(), decidedById: user.id }, user, 'plan:onay');
  }

  /** Ret nedeni zorunlu; fiyat nedeniyle reddedenler kampanya listesine düşer. */
  async reject(id: string, input: RejectParsed, user: AuthUser): Promise<PlanView> {
    return this.transition(id, ['TASLAK', 'TEKLIF'], { status: 'REDDEDILDI', rejectReason: input.reason, rejectNote: input.note, chosenOptionId: null, decidedAt: new Date(), decidedById: user.id }, user, 'plan:ret', input.reason);
  }

  // ── yardımcılar ──────────────────────────────────────────────────────

  private async transition(id: string, from: PlanStatus[], set: Partial<typeof treatmentPlans.$inferInsert>, user: AuthUser, action: string, detail?: string) {
    const r = await this.db
      .update(treatmentPlans)
      .set(set)
      .where(and(eq(treatmentPlans.id, id), inArray(treatmentPlans.status, from)))
      .returning({ patientId: treatmentPlans.patientId });
    if (!r.length) {
      const [p] = await this.db.select({ s: treatmentPlans.status }).from(treatmentPlans).where(eq(treatmentPlans.id, id));
      if (!p) throw new NotFoundException('Plan bulunamadı.');
      throw new ConflictException(`Plan bu durumda değiştirilemez (${p.s}). Değişiklik için planı düzenleyin; yeni sürüm açılır.`);
    }
    await this.accessLog.log({ userId: user.id, patientId: r[0].patientId, action, detail });
    return this.view(id);
  }

  /** Fiyat listeden kopyalanır; listeden farklı birim fiyatı yalnız plan:indirim yetkisi girebilir. */
  private async writeOptions(tx: Tx, planId: string, input: PlanParsed, user: AuthUser, oldPrices: Map<string, number>) {
    const ids = [...new Set(input.options.flatMap((o) => o.items.map((i) => i.priceItemId)))];
    const list = ids.length ? await tx.select().from(priceItems).where(inArray(priceItems.id, ids)) : [];
    const byId = new Map(list.map((p) => [p.id, p]));
    const canPrice = hasPermission(user.role as Role, 'plan:indirim');
    for (const [oi, o] of input.options.entries()) {
      const [opt] = await tx.insert(planOptions).values({ planId, label: o.label, title: o.title, sort: oi }).returning({ id: planOptions.id });
      const rows = o.items.map((it, ii) => {
        const p = byId.get(it.priceItemId);
        if (!p) throw new BadRequestException('Fiyat listesinde olmayan bir işlem seçildi.');
        if (!p.active && !oldPrices.has(p.id)) throw new BadRequestException(`"${p.name}" artık listede aktif değil.`);
        if (p.perTooth && it.tooth === null) throw new BadRequestException(`"${p.name}" için diş seçilmeli.`);
        const listPrice = oldPrices.get(p.id) ?? p.priceKurus;
        if (it.unitKurus !== undefined && it.unitKurus !== listPrice && !canPrice) {
          throw new ForbiddenException('Kalem fiyatını yalnız yönetici hekim değiştirebilir.');
        }
        return {
          optionId: opt.id, tooth: it.tooth, priceItemId: p.id, name: p.name, unitKurus: it.unitKurus ?? listPrice,
          qty: p.perTooth ? 1 : it.qty, stage: it.stage, sessions: it.sessions, note: it.note, sort: ii,
        };
      });
      await tx.insert(planItems).values(rows);
    }
  }

  /** Düzenlenen planda daha önce kopyalanmış fiyatlar korunur (liste sonradan değişse de). */
  private async currentPrices(planId: string): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ pid: planItems.priceItemId, unit: planItems.unitKurus })
      .from(planItems)
      .innerJoin(planOptions, eq(planOptions.id, planItems.optionId))
      .where(eq(planOptions.planId, planId));
    return new Map(rows.filter((r) => r.pid).map((r) => [r.pid!, r.unit]));
  }

  private assertDiscount(input: PlanParsed, cur: { discountType: string; discountValue: number } | null, user: AuthUser) {
    const changed = cur ? cur.discountType !== input.discountType || cur.discountValue !== input.discountValue : input.discountType !== 'YOK' && input.discountValue > 0;
    if (changed && !hasPermission(user.role as Role, 'plan:indirim')) throw new ForbiddenException('İndirimi yalnız yönetici hekim belirleyebilir.');
  }

  private async resolveDoctor(doctorId: string | undefined, user: AuthUser): Promise<string> {
    if (!doctorId) {
      if (!isDoctorRole(user.role)) throw new BadRequestException('Planın hekimi seçilmeli.');
      return user.id;
    }
    const [d] = await this.db.select({ id: users.id, role: users.role }).from(users).where(and(eq(users.id, doctorId), eq(users.active, true)));
    if (!d || !isDoctorRole(d.role)) throw new BadRequestException('Planın hekimi geçerli değil.');
    return d.id;
  }

  private async view(id: string): Promise<PlanView> {
    const [row] = await this.db
      .select({ p: treatmentPlans, patientFirst: patients.firstName, patientLast: patients.lastName, doctorName: doctor.fullName, deciderName: decider.fullName })
      .from(treatmentPlans)
      .innerJoin(patients, eq(patients.id, treatmentPlans.patientId))
      .innerJoin(doctor, eq(doctor.id, treatmentPlans.doctorId))
      .leftJoin(decider, eq(decider.id, treatmentPlans.decidedById))
      .where(eq(treatmentPlans.id, id));
    if (!row) throw new NotFoundException('Plan bulunamadı.');
    const p = row.p;
    const opts = await this.db.select().from(planOptions).where(eq(planOptions.planId, id)).orderBy(asc(planOptions.sort));
    const items = opts.length
      ? await this.db.select().from(planItems).where(inArray(planItems.optionId, opts.map((o) => o.id))).orderBy(asc(planItems.stage), asc(planItems.sort))
      : [];
    const options: PlanOptionView[] = opts.map((o) => {
      const its = items.filter((i) => i.optionId === o.id);
      const subtotal = its.reduce((n, i) => n + i.unitKurus * i.qty, 0);
      const discount = discountOf(subtotal, p.discountType as DiscountType, p.discountValue);
      return {
        id: o.id, label: o.label, title: o.title, subtotalKurus: subtotal, discountKurus: discount, totalKurus: subtotal - discount,
        items: its.map((i) => ({ id: i.id, tooth: i.tooth, priceItemId: i.priceItemId, name: i.name, unitKurus: i.unitKurus, qty: i.qty, stage: i.stage, sessions: i.sessions, note: i.note })),
      };
    });
    const versions = await this.db
      .select({ id: treatmentPlans.id, version: treatmentPlans.version, status: treatmentPlans.status, createdAt: treatmentPlans.createdAt })
      .from(treatmentPlans)
      .where(eq(treatmentPlans.rootId, p.rootId))
      .orderBy(desc(treatmentPlans.version));
    return {
      id: p.id, patient: { id: p.patientId, name: `${row.patientFirst} ${row.patientLast}` }, doctor: { id: p.doctorId, name: row.doctorName },
      title: p.title, status: p.status, version: p.version, rootId: p.rootId,
      discountType: p.discountType as DiscountType, discountValue: p.discountValue, discountNote: p.discountNote,
      options, chosenOptionId: p.chosenOptionId, rejectReason: (p.rejectReason as RejectReason) ?? null, rejectNote: p.rejectNote,
      decidedAt: p.decidedAt?.toISOString() ?? null, decidedBy: row.deciderName,
      createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
      versions: versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })),
    };
  }

  async summaries(where: ReturnType<typeof and>, limit = 100): Promise<PlanSummary[]> {
    const rows = await this.db
      .select({ p: treatmentPlans, first: patients.firstName, last: patients.lastName, doctorName: doctor.fullName })
      .from(treatmentPlans)
      .innerJoin(patients, eq(patients.id, treatmentPlans.patientId))
      .innerJoin(doctor, eq(doctor.id, treatmentPlans.doctorId))
      .where(where)
      .orderBy(desc(treatmentPlans.updatedAt))
      .limit(limit);
    if (!rows.length) return [];
    const opts = await this.db
      .select({ planId: planOptions.planId, id: planOptions.id, sub: sql<number>`coalesce(sum(${planItems.unitKurus} * ${planItems.qty}), 0)::int` })
      .from(planOptions)
      .leftJoin(planItems, eq(planItems.optionId, planOptions.id))
      .where(inArray(planOptions.planId, rows.map((r) => r.p.id)))
      .groupBy(planOptions.planId, planOptions.id);
    return rows.map(({ p, first, last, doctorName }) => {
      const mine = opts.filter((o) => o.planId === p.id);
      const pick = mine.find((o) => o.id === p.chosenOptionId) ?? mine.reduce<(typeof mine)[number] | undefined>((a, b) => (!a || b.sub < a.sub ? b : a), undefined);
      const sub = pick?.sub ?? 0;
      return {
        id: p.id, patient: { id: p.patientId, name: `${first} ${last}` }, doctor: { id: p.doctorId, name: doctorName },
        title: p.title, status: p.status, version: p.version, optionCount: mine.length,
        totalKurus: sub - discountOf(sub, p.discountType as DiscountType, p.discountValue),
        rejectReason: (p.rejectReason as RejectReason) ?? null, updatedAt: p.updatedAt.toISOString(),
      };
    });
  }

  private async assertPatient(id: string) {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, id));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
  }
}
