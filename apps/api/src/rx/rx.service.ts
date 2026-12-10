import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { isDoctorRole, rxConflicts, rxSmsText, type AnamnesisData, type PrescriptionView, type RxConflict, type RxItem, type RxTemplate } from '@dentclub/shared';
import { and, asc, desc, eq, ne, type SQL } from 'drizzle-orm';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { anamnesisRecords, patients, prescriptions, rxTemplates, users } from '../db/schema';
import { MessagesService } from '../settings/messages.service';
import { MessageSender } from '../recall/message-sender';
import type { PrescriptionParsed, RxTemplateParsed } from './rx.schema';

const tplView = (t: typeof rxTemplates.$inferSelect): RxTemplate => ({ id: t.id, name: t.name, diagnosis: t.diagnosis, items: t.items as RxItem[], active: t.active });

@Injectable()
export class RxService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
    private readonly messages: MessagesService,
    private readonly sender: MessageSender,
  ) {}

  async templates(all = false): Promise<RxTemplate[]> {
    const rows = await this.db.select().from(rxTemplates).where(all ? undefined : eq(rxTemplates.active, true)).orderBy(asc(rxTemplates.name));
    return rows.map(tplView);
  }

  async saveTemplate(input: RxTemplateParsed, user: AuthUser, id?: string): Promise<RxTemplate> {
    const [dup] = await this.db.select({ id: rxTemplates.id }).from(rxTemplates).where(id ? and(eq(rxTemplates.name, input.name), ne(rxTemplates.id, id)) : eq(rxTemplates.name, input.name));
    if (dup) throw new ConflictException('Bu adla bir şablon var.');
    const [r] = id
      ? await this.db.update(rxTemplates).set(input).where(eq(rxTemplates.id, id)).returning()
      : await this.db.insert(rxTemplates).values(input).returning();
    if (!r) throw new NotFoundException('Şablon bulunamadı.');
    await this.accessLog.log({ userId: user.id, action: id ? 'recete-sablon:guncelle' : 'recete-sablon:olustur', detail: input.name });
    return tplView(r);
  }

  async list(patientId: string, user: AuthUser): Promise<PrescriptionView[]> {
    const list = await this.views(eq(prescriptions.patientId, patientId));
    await this.accessLog.log({ userId: user.id, patientId, action: 'recete:goruntule', detail: `${list.length} reçete` });
    return list;
  }

  /** Reçeteyi hekim yazar. Alerji/ilaç çakışması varsa gerekçe zorunlu; gerekçe ve uyarılar kayda girer. */
  async create(patientId: string, input: PrescriptionParsed, user: AuthUser): Promise<PrescriptionView> {
    if (!isDoctorRole(user.role)) throw new ForbiddenException('Reçeteyi hekim yazar.');
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
    const [a] = await this.db.select({ data: anamnesisRecords.data, version: anamnesisRecords.version }).from(anamnesisRecords)
      .where(eq(anamnesisRecords.patientId, patientId)).orderBy(desc(anamnesisRecords.version)).limit(1);
    const conflicts: RxConflict[] = rxConflicts(input.items, (a?.data as AnamnesisData) ?? null);
    if (conflicts.length && (input.overrideReason?.length ?? 0) < 5) {
      throw new BadRequestException({ message: 'Alerji / ilaç uyarısı var; devam etmek için gerekçe yazın.', fields: [{ field: 'overrideReason', message: 'Gerekçe gerekli (en az 5 karakter)' }] });
    }
    const [r] = await this.db.insert(prescriptions).values({
      patientId, doctorId: user.id, diagnosis: input.diagnosis, items: input.items, conflicts,
      overrideReason: conflicts.length ? input.overrideReason : null, anamnesisVersion: a?.version ?? null,
    }).returning({ id: prescriptions.id, no: prescriptions.no });
    await this.accessLog.log({ userId: user.id, patientId, action: 'recete:olustur', detail: `#${r.no}${conflicts.length ? ` · uyarı geçildi: ${input.overrideReason}` : ''}` });
    return this.one(r.id);
  }

  /** Reçete bilgisi hastaya SMS ile gider. Test modunda (kayit) gönderilmiş sayılmaz: smsAt yazılmaz, smsTest döner. */
  async sms(id: string, user: AuthUser): Promise<PrescriptionView> {
    const v = await this.one(id);
    if (!v.patient.phone) throw new BadRequestException('Hastanın telefonu yok.');
    const settings = await this.messages.channels();
    const text = rxSmsText(v, settings.clinicName);
    if (!this.sender.live) return { ...v, smsText: text, smsTest: true };
    try {
      await this.sender.send('SMS', v.patient.phone, text, settings);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    await this.db.update(prescriptions).set({ smsAt: new Date(), smsText: text }).where(eq(prescriptions.id, id));
    await this.accessLog.log({ userId: user.id, patientId: v.patient.id, action: 'recete:sms', detail: `#${v.no}` });
    return this.one(id);
  }

  private async one(id: string): Promise<PrescriptionView> {
    const [v] = await this.views(eq(prescriptions.id, id));
    if (!v) throw new NotFoundException('Reçete bulunamadı.');
    return v;
  }

  private async views(where: SQL): Promise<PrescriptionView[]> {
    const rows = await this.db
      .select({ r: prescriptions, p: { first: patients.firstName, last: patients.lastName, tc: patients.nationalId, phone: patients.phone }, doc: users.fullName })
      .from(prescriptions)
      .innerJoin(patients, eq(patients.id, prescriptions.patientId))
      .innerJoin(users, eq(users.id, prescriptions.doctorId))
      .where(where)
      .orderBy(desc(prescriptions.createdAt));
    return rows.map(({ r, p, doc }) => ({
      id: r.id, no: r.no,
      patient: { id: r.patientId, name: `${p.first} ${p.last}`, nationalId: p.tc, phone: p.phone },
      doctor: { id: r.doctorId, name: doc },
      diagnosis: r.diagnosis, items: r.items as RxItem[], conflicts: r.conflicts as RxConflict[], overrideReason: r.overrideReason,
      smsAt: r.smsAt?.toISOString() ?? null, smsText: r.smsText, createdAt: r.createdAt.toISOString(),
    }));
  }
}
