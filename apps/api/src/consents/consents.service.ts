import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { isMinor, type ConsentKind, type ConsentStatus, type ConsentTemplate, type PatientConsentView, type SignerRelation } from '@dentclub/shared';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { consentItems, consentTemplates, patientConsents, patients, planItems, planOptions, treatmentPlans, users } from '../db/schema';
import type { ConsentParsed, TemplateParsed } from './consents.schema';

@Injectable()
export class ConsentsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
  ) {}

  // ── Şablonlar ───────────────────────────────────────────────────────

  async templates(includeInactive = false): Promise<ConsentTemplate[]> {
    const rows = await this.db
      .select()
      .from(consentTemplates)
      .where(includeInactive ? undefined : eq(consentTemplates.active, true))
      .orderBy(asc(consentTemplates.kind), asc(consentTemplates.title));
    return rows.map((r) => ({ id: r.id, kind: r.kind as ConsentKind, title: r.title, body: r.body, aftercare: r.aftercare, priceItemIds: r.priceItemIds, version: r.version, active: r.active }));
  }

  /** Metin değişirse sürüm artar; daha önce imzalanan onamlar kendi kopyasını korur. */
  async saveTemplate(input: TemplateParsed, user: AuthUser, id?: string): Promise<ConsentTemplate> {
    const [dupe] = await this.db
      .select({ id: consentTemplates.id })
      .from(consentTemplates)
      .where(and(sql`lower(${consentTemplates.title}) = lower(${input.title})`, id ? sql`${consentTemplates.id} <> ${id}` : undefined));
    if (dupe) throw new ConflictException('Bu başlıkla bir şablon zaten var.');
    let savedId = id;
    if (id) {
      const [cur] = await this.db.select().from(consentTemplates).where(eq(consentTemplates.id, id));
      if (!cur) throw new NotFoundException('Şablon bulunamadı.');
      const textChanged = cur.body !== input.body || (cur.aftercare ?? null) !== input.aftercare || cur.title !== input.title;
      await this.db.update(consentTemplates).set({ ...input, version: textChanged ? cur.version + 1 : cur.version }).where(eq(consentTemplates.id, id));
    } else {
      [{ id: savedId }] = await this.db.insert(consentTemplates).values(input).returning({ id: consentTemplates.id });
    }
    await this.accessLog.log({ userId: user.id, action: id ? 'onam-sablon:guncelle' : 'onam-sablon:ekle', detail: input.title });
    return (await this.templates(true)).find((t) => t.id === savedId)!;
  }

  // ── Hasta onamları ─────────────────────────────────────────────────

  async list(patientId: string, user: AuthUser): Promise<PatientConsentView[]> {
    await this.patient(patientId);
    const rows = await this.db
      .select({ c: patientConsents, by: users.fullName })
      .from(patientConsents)
      .leftJoin(users, eq(users.id, patientConsents.takenById))
      .where(eq(patientConsents.patientId, patientId))
      .orderBy(desc(patientConsents.signedAt));
    const items = rows.length ? await this.db.select().from(consentItems).where(inArray(consentItems.consentId, rows.map((r) => r.c.id))) : [];
    await this.accessLog.log({ userId: user.id, patientId, action: 'onam:listele' });
    return rows.map(({ c, by }) => ({
      id: c.id, templateId: c.templateId, kind: c.kind as ConsentKind, title: c.title, templateVersion: c.templateVersion, body: c.body, aftercare: c.aftercare,
      items: items.filter((i) => i.consentId === c.id).map((i) => ({ planItemId: i.planItemId ?? '', tooth: i.tooth, name: i.name })),
      signerName: c.signerName, signerRelation: c.signerRelation as SignerRelation, signedAt: c.signedAt.toISOString(), takenBy: by ?? 'Hasta (online)',
    }));
  }

  async signature(id: string, user: AuthUser): Promise<{ signature: string }> {
    const [c] = await this.db.select({ s: patientConsents.signature, p: patientConsents.patientId }).from(patientConsents).where(eq(patientConsents.id, id));
    if (!c) throw new NotFoundException('Onam bulunamadı.');
    await this.accessLog.log({ userId: user.id, patientId: c.p, action: 'onam:imza-goruntule' });
    return { signature: c.s };
  }

  async create(patientId: string, input: ConsentParsed, user: AuthUser): Promise<PatientConsentView> {
    const id = await this.insert(patientId, input, user.id);
    await this.accessLog.log({ userId: user.id, patientId, action: 'onam:imzala', detail: id.detail });
    return (await this.list(patientId, user)).find((c) => c.id === id.id)!;
  }

  /** İmzalı onamı yazar. takenById boşsa hasta portaldan imzalamıştır (DENT-20). */
  async insert(patientId: string, input: ConsentParsed, takenById: string | null): Promise<{ id: string; detail: string }> {
    const p = await this.patient(patientId);
    const [t] = await this.db.select().from(consentTemplates).where(eq(consentTemplates.id, input.templateId));
    if (!t || !t.active) throw new BadRequestException('Onam şablonu bulunamadı ya da pasif.');
    if (isMinor(p.birthDate) && input.signerRelation === 'HASTA') {
      throw new BadRequestException('Hasta 18 yaşından küçük: onamı veli ya da vasi imzalamalı.');
    }
    const items = input.planItemIds.length
      ? await this.db
          .select({ id: planItems.id, tooth: planItems.tooth, name: planItems.name, priceItemId: planItems.priceItemId })
          .from(planItems)
          .innerJoin(planOptions, eq(planOptions.id, planItems.optionId))
          .innerJoin(treatmentPlans, eq(treatmentPlans.id, planOptions.planId))
          .where(and(inArray(planItems.id, input.planItemIds), eq(treatmentPlans.patientId, patientId)))
      : [];
    if (items.length !== new Set(input.planItemIds).size) throw new BadRequestException('Seçilen tedavi kalemleri bu hastaya ait değil.');
    if (t.kind === 'ISLEM' && !items.length) throw new BadRequestException('İşlem onamı en az bir tedavi kalemine bağlanmalı.');
    const id = await this.db.transaction(async (tx) => {
      const [c] = await tx
        .insert(patientConsents)
        .values({ patientId, templateId: t.id, templateVersion: t.version, kind: t.kind, title: t.title, body: t.body, aftercare: t.aftercare, signerName: input.signerName, signerRelation: input.signerRelation, signature: input.signature, takenById, signedVia: takenById ? 'KLINIK' : 'PORTAL' })
        .returning({ id: patientConsents.id });
      if (items.length) await tx.insert(consentItems).values(items.map((i) => ({ consentId: c.id, planItemId: i.id, priceItemId: i.priceItemId, tooth: i.tooth, name: i.name })));
      return c.id;
    });
    return { id, detail: `${t.title} v${t.version}` };
  }

  /**
   * Onam durumu: genel onam alınmış mı; onaylı planların seçilen seçeneğindeki
   * işlem onamı gerektiren kalemlerden hangileri için imza yok (işlem + diş ile eşleşir).
   */
  async status(patientId: string): Promise<ConsentStatus> {
    await this.patient(patientId);
    const [g] = await this.db
      .select({ id: patientConsents.id })
      .from(patientConsents)
      .where(and(eq(patientConsents.patientId, patientId), eq(patientConsents.kind, 'GENEL')))
      .limit(1);
    const tpls = await this.db.select().from(consentTemplates).where(and(eq(consentTemplates.kind, 'ISLEM'), eq(consentTemplates.active, true)));
    const tplOf = (pid: string | null) => (pid ? tpls.find((t) => t.priceItemIds.includes(pid)) : undefined);
    const approved = await this.db
      .select({ id: planItems.id, planId: treatmentPlans.id, tooth: planItems.tooth, name: planItems.name, priceItemId: planItems.priceItemId })
      .from(planItems)
      .innerJoin(planOptions, eq(planOptions.id, planItems.optionId))
      .innerJoin(treatmentPlans, and(eq(treatmentPlans.id, planOptions.planId), eq(treatmentPlans.chosenOptionId, planOptions.id)))
      .where(and(eq(treatmentPlans.patientId, patientId), eq(treatmentPlans.status, 'ONAYLANDI'), isNotNull(planItems.priceItemId)));
    const covered = await this.db
      .select({ priceItemId: consentItems.priceItemId, tooth: consentItems.tooth })
      .from(consentItems)
      .innerJoin(patientConsents, eq(patientConsents.id, consentItems.consentId))
      .where(eq(patientConsents.patientId, patientId));
    const key = (pid: string | null, tooth: number | null) => `${pid}:${tooth ?? ''}`;
    const done = new Set(covered.map((c) => key(c.priceItemId, c.tooth)));
    return {
      general: !!g,
      missing: approved
        .filter((i) => tplOf(i.priceItemId) && !done.has(key(i.priceItemId, i.tooth)))
        .map((i) => {
          const t = tplOf(i.priceItemId)!;
          return { planItemId: i.id, planId: i.planId, tooth: i.tooth, name: i.name, templateId: t.id, templateTitle: t.title };
        }),
    };
  }

  private async patient(id: string) {
    const [p] = await this.db.select({ id: patients.id, birthDate: patients.birthDate }).from(patients).where(eq(patients.id, id));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
    return p;
  }
}
