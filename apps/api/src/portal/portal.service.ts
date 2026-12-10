import { createHash, randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  anamnesisDue, criticalAlerts, isMinor, normPhone, PORTAL_OTP, REQUEST_PARTS,
  type AnamnesisData, type AppointmentRequestView, type AppointmentStatus, type PortalAftercare, type PortalConsentInput,
  type PortalConsents, type PortalConsentTodo, type PortalHome, type PortalPlan, type RequestPart, type RequestStatus,
} from '@dentclub/shared';
import { and, desc, eq, gte, inArray, isNull, max, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { TokenService } from '../auth/token.service';
import { AccessLogService } from '../common/access-log.service';
import { clinicToday, toClinicLocal } from '../common/clinic-time';
import { ConsentsService } from '../consents/consents.service';
import { Database, DB } from '../db/db.module';
import {
  anamnesisRecords, appointmentRequests, appointments, consentItems, consentTemplates, patientConsents, patientOtps, patients,
  planItems, planOptions, procedureTypes, treatmentPlans, users,
} from '../db/schema';
import { NotificationsService } from '../mobile/notifications.service';
import { MessageSender } from '../recall/message-sender';
import { MessagesService } from '../settings/messages.service';

const OPEN: AppointmentStatus[] = ['PLANLANDI', 'ONAYLANDI'];
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const trDate = (iso: string) => iso.split('-').reverse().join('.');

/** Kod düz saklanmaz: telefon + kod + sunucu sırrı ile özetlenir. */
export const otpHash = (phone: string, code: string) => createHash('sha256').update(`${phone}:${code}:${process.env.JWT_SECRET}`).digest('hex');

const phoneField = z.string().transform((v, c) => normPhone(v) ?? (c.addIssue({ code: 'custom', message: 'Telefon 5XX XXX XX XX biçiminde olmalı' }), z.NEVER));
export const codeRequestSchema = z.object({ phone: phoneField });
export const verifySchema = z.object({ phone: phoneField, code: z.string().regex(/^\d{6}$/, 'Kod 6 haneli olmalı'), patientId: z.uuid().optional() });
export const requestSchema = z.object({
  firstName: z.string().trim().min(1, 'Ad gerekli').max(60).optional(),
  lastName: z.string().trim().min(1, 'Soyad gerekli').max(60).optional(),
  phone: phoneField.optional(),
  procedureTypeId: z.uuid().nullable().default(null),
  preferredDate: z.iso.date('Tarih seçin'),
  part: z.enum(Object.keys(REQUEST_PARTS) as [RequestPart, ...RequestPart[]]),
  note: z.string().trim().max(500).default(''),
});
export const closeRequestSchema = z.object({ status: z.enum(['RANDEVU', 'RED']), appointmentId: z.uuid().nullable().default(null) });

@Injectable()
export class PortalService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly tokens: TokenService,
    private readonly sender: MessageSender,
    private readonly messages: MessagesService,
    private readonly notifications: NotificationsService,
    private readonly consents: ConsentsService,
    private readonly accessLog: AccessLogService,
  ) {}

  // ── HP-01 giriş: telefon + SMS kodu ──
  private holders(phone: string) {
    return this.db.select({ id: patients.id, firstName: patients.firstName, lastName: patients.lastName })
      .from(patients).where(or(eq(patients.phone, phone), eq(patients.guardianPhone, phone))).orderBy(patients.firstName);
  }

  /** Kayıtlı olmayan numaraya da aynı yanıt döner (numara taraması yapılamasın). */
  async requestCode(phone: string, now = new Date()): Promise<{ sent: true }> {
    const [last] = await this.db.select({ at: patientOtps.createdAt }).from(patientOtps).where(eq(patientOtps.phone, phone)).orderBy(desc(patientOtps.createdAt)).limit(1);
    if (last && now.getTime() - last.at.getTime() < PORTAL_OTP.tekrarSn * 1000) {
      throw new HttpException('Yeni kod için biraz bekleyin.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!(await this.holders(phone)).length) return { sent: true };
    const code = String(randomInt(0, 10 ** PORTAL_OTP.haneler)).padStart(PORTAL_OTP.haneler, '0');
    await this.db.insert(patientOtps).values({ phone, codeHash: otpHash(phone, code), expiresAt: new Date(now.getTime() + PORTAL_OTP.gecerlilikDk * 60_000) });
    const settings = await this.messages.channels();
    await this.sender.send('SMS', phone, `${settings.clinicName} giriş kodunuz: ${code}. ${PORTAL_OTP.gecerlilikDk} dakika geçerlidir. Kimseyle paylaşmayın.`, settings);
    return { sent: true };
  }

  /** Aynı numarada birden çok hasta (aile, veli) varsa önce seçim listesi döner; kod seçimle tekrar gönderilir. */
  async verify(phone: string, code: string, patientId?: string, now = new Date()) {
    const [otp] = await this.db.select().from(patientOtps)
      .where(and(eq(patientOtps.phone, phone), isNull(patientOtps.usedAt), gte(patientOtps.expiresAt, now)))
      .orderBy(desc(patientOtps.createdAt)).limit(1);
    if (!otp || otp.attempts >= PORTAL_OTP.denemeHakki) throw new BadRequestException('Kodun süresi doldu. Yeni kod isteyin.');
    if (otp.codeHash !== otpHash(phone, code)) {
      await this.db.update(patientOtps).set({ attempts: otp.attempts + 1 }).where(eq(patientOtps.id, otp.id));
      throw new BadRequestException('Kod hatalı.');
    }
    const list = await this.holders(phone);
    const chosen = patientId ? list.find((p) => p.id === patientId) : list.length === 1 ? list[0] : undefined;
    if (!chosen) {
      if (patientId) throw new BadRequestException('Seçilen hasta bu numaraya kayıtlı değil.');
      return { choices: list.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}` })) };
    }
    await this.db.update(patientOtps).set({ usedAt: now }).where(eq(patientOtps.id, otp.id));
    await this.accessLog.log({ userId: null, patientId: chosen.id, action: 'portal:giris' });
    return { token: await this.tokens.signPatient(chosen.id) };
  }

  // ── HP-02 ana sayfa / randevularım ──
  async home(patientId: string, now = new Date()): Promise<PortalHome> {
    const [p] = await this.db.select().from(patients).where(eq(patients.id, patientId));
    const since = new Date(now.getTime() - 90 * 86_400_000);
    const appts = await this.db
      .select({ a: appointments, doctor: users.fullName, procedure: procedureTypes.name })
      .from(appointments).innerJoin(users, eq(users.id, appointments.doctorId)).leftJoin(procedureTypes, eq(procedureTypes.id, appointments.procedureTypeId))
      .where(and(eq(appointments.patientId, patientId), gte(appointments.startsAt, since)))
      .orderBy(desc(appointments.startsAt)).limit(30);
    const [an] = await this.db.select({ at: max(anamnesisRecords.createdAt) }).from(anamnesisRecords).where(eq(anamnesisRecords.patientId, patientId));
    const procs = await this.db.select({ id: procedureTypes.id, name: procedureTypes.name }).from(procedureTypes).where(eq(procedureTypes.active, true)).orderBy(procedureTypes.name);
    return {
      patient: { id: p.id, firstName: p.firstName, lastName: p.lastName, minor: isMinor(p.birthDate) },
      clinicName: (await this.messages.channels()).clinicName,
      appointments: appts.map(({ a, doctor, procedure }) => ({
        id: a.id, startsAt: a.startsAt.toISOString(), doctor, procedure, status: a.status, canAnswer: a.startsAt > now && OPEN.includes(a.status),
      })),
      requests: await this.requests({ patientId, limit: 10 }),
      procedures: procs,
      todo: { anamnesis: anamnesisDue(an?.at?.toISOString() ?? null, now), consents: (await this.pendingConsents(patientId)).length },
    };
  }

  async answer(patientId: string, appointmentId: string, reply: 'ONAY' | 'ERTELE', now = new Date()) {
    const [a] = await this.db.select().from(appointments).where(and(eq(appointments.id, appointmentId), eq(appointments.patientId, patientId)));
    if (!a) throw new NotFoundException('Randevu bulunamadı.');
    if (a.startsAt <= now || !OPEN.includes(a.status)) throw new ConflictException('Bu randevu için yanıt verilemiyor. Lütfen kliniği arayın.');
    await this.db.update(appointments)
      .set(reply === 'ONAY' ? { status: 'ONAYLANDI', updatedAt: now } : { status: 'IPTAL', cancelReason: 'Hasta ertelemek istedi (hasta portalı)', updatedAt: now })
      .where(and(eq(appointments.id, a.id), eq(appointments.startsAt, a.startsAt)));
    await this.accessLog.log({ userId: null, patientId, action: reply === 'ONAY' ? 'portal:randevu-onay' : 'portal:randevu-ertele' });
    if (reply === 'ERTELE') {
      const [p] = await this.db.select({ f: patients.firstName, l: patients.lastName }).from(patients).where(eq(patients.id, patientId));
      const local = toClinicLocal(a.startsAt);
      for (const u of new Set([a.doctorId, ...(await this.staff(['ASISTAN']))])) {
        await this.notifications.notify(u, { kind: 'RANDEVU_ERTELEME', title: 'Hasta ertelemek istiyor', body: `${p.f} ${p.l} · ${trDate(local.date)} ${local.time.slice(0, 5)} randevusu boşaldı; yeni gün için arayın.`, link: `hastalar/${patientId}` });
      }
    }
    return this.home(patientId, now);
  }

  // ── HP-03 online randevu talebi ──
  /** patientId verilirse portal, verilmezse web sitesi formu (ad + telefon zorunlu). */
  async createRequest(input: z.infer<typeof requestSchema>, patientId: string | null, now = new Date()): Promise<AppointmentRequestView> {
    const today = clinicToday(now);
    if (input.preferredDate < today || input.preferredDate > addDays(today, 90)) throw new BadRequestException('Tarih bugünden itibaren 90 gün içinde olmalı.');
    let who: { patientId: string | null; firstName: string; lastName: string; phone: string };
    if (patientId) {
      const [p] = await this.db.select().from(patients).where(eq(patients.id, patientId));
      who = { patientId, firstName: p.firstName, lastName: p.lastName, phone: p.phone };
    } else {
      if (!input.firstName || !input.lastName || !input.phone) throw new BadRequestException('Ad, soyad ve telefon gerekli.');
      const match = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.phone, input.phone));
      who = { patientId: match.length === 1 ? match[0].id : null, firstName: input.firstName, lastName: input.lastName, phone: input.phone };
    }
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(appointmentRequests)
      .where(and(eq(appointmentRequests.phone, who.phone), eq(appointmentRequests.status, 'BEKLIYOR')));
    if (n >= 3) throw new HttpException('Bekleyen talepleriniz var. Klinik sizi arayacak.', HttpStatus.TOO_MANY_REQUESTS);
    if (input.procedureTypeId) {
      const [pt] = await this.db.select({ id: procedureTypes.id }).from(procedureTypes).where(and(eq(procedureTypes.id, input.procedureTypeId), eq(procedureTypes.active, true)));
      if (!pt) throw new BadRequestException('İşlem bulunamadı.');
    }
    const [r] = await this.db.insert(appointmentRequests).values({ ...who, procedureTypeId: input.procedureTypeId, preferredDate: input.preferredDate, part: input.part, note: input.note }).returning({ id: appointmentRequests.id });
    for (const u of await this.staff(['ASISTAN', 'YONETICI'])) {
      await this.notifications.notify(u, { kind: 'RANDEVU_TALEBI', title: 'Online randevu talebi', body: `${who.firstName} ${who.lastName} · ${trDate(input.preferredDate)} ${REQUEST_PARTS[input.part]}`, link: 'takvim' });
    }
    return (await this.requests({ id: r.id }))[0];
  }

  async requests(f: { id?: string; patientId?: string; status?: RequestStatus; limit?: number }): Promise<AppointmentRequestView[]> {
    const rows = await this.db.select({ r: appointmentRequests, procedure: procedureTypes.name }).from(appointmentRequests)
      .leftJoin(procedureTypes, eq(procedureTypes.id, appointmentRequests.procedureTypeId))
      .where(and(
        f.id ? eq(appointmentRequests.id, f.id) : undefined,
        f.patientId ? eq(appointmentRequests.patientId, f.patientId) : undefined,
        f.status ? eq(appointmentRequests.status, f.status) : undefined,
      ))
      .orderBy(desc(appointmentRequests.createdAt)).limit(f.limit ?? 200);
    return rows.map(({ r, procedure }) => ({
      id: r.id, name: `${r.firstName} ${r.lastName}`, phone: r.phone, patientId: r.patientId, procedure, preferredDate: r.preferredDate,
      part: r.part as RequestPart, note: r.note, status: r.status as RequestStatus, createdAt: r.createdAt.toISOString(),
    }));
  }

  /** Personel: talebi randevuya çevrildi ya da kapatıldı olarak işaretler. */
  async closeRequest(id: string, input: z.infer<typeof closeRequestSchema>, userId: string): Promise<AppointmentRequestView> {
    const [r] = await this.db.select().from(appointmentRequests).where(eq(appointmentRequests.id, id));
    if (!r) throw new NotFoundException('Talep bulunamadı.');
    if (r.status !== 'BEKLIYOR') throw new ConflictException('Talep zaten kapatılmış.');
    if (input.appointmentId) {
      const [a] = await this.db.select({ p: appointments.patientId }).from(appointments).where(eq(appointments.id, input.appointmentId));
      if (!a || (r.patientId && a.p !== r.patientId)) throw new BadRequestException('Randevu bu talebe ait değil.');
    }
    await this.db.update(appointmentRequests)
      .set({ status: input.status, appointmentId: input.status === 'RANDEVU' ? input.appointmentId : null, handledById: userId, handledAt: new Date() })
      .where(eq(appointmentRequests.id, id));
    return (await this.requests({ id }))[0];
  }

  // ── HP-04 tedavi planım (fiyatsız) ──
  async plans(patientId: string): Promise<PortalPlan[]> {
    const plans = await this.db.select({ p: treatmentPlans, doctor: users.fullName }).from(treatmentPlans).innerJoin(users, eq(users.id, treatmentPlans.doctorId))
      .where(and(eq(treatmentPlans.patientId, patientId), inArray(treatmentPlans.status, ['TEKLIF', 'ONAYLANDI'])))
      .orderBy(desc(treatmentPlans.createdAt));
    if (!plans.length) return [];
    const opts = await this.db.select().from(planOptions).where(inArray(planOptions.planId, plans.map((x) => x.p.id))).orderBy(planOptions.sort);
    const items = opts.length ? await this.db.select().from(planItems).where(inArray(planItems.optionId, opts.map((o) => o.id))).orderBy(planItems.stage, planItems.sort) : [];
    await this.accessLog.log({ userId: null, patientId, action: 'portal:plan-goruntule' });
    return plans.map(({ p, doctor }) => ({
      id: p.id, title: p.title, status: p.status, doctor,
      options: opts.filter((o) => o.planId === p.id && (p.status !== 'ONAYLANDI' || o.id === p.chosenOptionId)).map((o) => ({
        id: o.id, label: o.label, title: o.title, chosen: o.id === p.chosenOptionId,
        items: items.filter((i) => i.optionId === o.id).map((i) => ({ tooth: i.tooth, name: i.name, qty: i.qty, stage: i.stage, sessions: i.sessions, note: i.note })),
      })),
    }));
  }

  // ── HP-05 anamnez ──
  async anamnesis(patientId: string): Promise<{ data: AnamnesisData | null; at: string | null; due: boolean }> {
    const [r] = await this.db.select().from(anamnesisRecords).where(eq(anamnesisRecords.patientId, patientId)).orderBy(desc(anamnesisRecords.version)).limit(1);
    return { data: (r?.data as AnamnesisData) ?? null, at: r?.createdAt.toISOString() ?? null, due: anamnesisDue(r?.createdAt.toISOString() ?? null) };
  }

  async saveAnamnesis(patientId: string, data: AnamnesisData) {
    const critical = criticalAlerts(data);
    const version = await this.db.transaction(async (tx) => {
      const [{ v }] = await tx.select({ v: max(anamnesisRecords.version) }).from(anamnesisRecords).where(eq(anamnesisRecords.patientId, patientId));
      await tx.insert(anamnesisRecords).values({ patientId, version: (v ?? 0) + 1, data, critical, createdById: null });
      return (v ?? 0) + 1;
    });
    await this.accessLog.log({ userId: null, patientId, action: 'portal:anamnez', detail: `v${version}, ${critical.length} kritik uyarı` });
    await this.formNotice(patientId, 'anamnez formunu güncelledi', critical.length ? ` (${critical.length} kritik uyarı)` : '');
    return this.anamnesis(patientId);
  }

  // ── HP-06 onam imzalama ──
  private async pendingConsents(patientId: string): Promise<PortalConsentTodo[]> {
    const st = await this.consents.status(patientId);
    const out: PortalConsentTodo[] = [];
    if (!st.general) {
      const [g] = await this.db.select().from(consentTemplates).where(and(eq(consentTemplates.kind, 'GENEL'), eq(consentTemplates.active, true))).orderBy(consentTemplates.createdAt).limit(1);
      if (g) out.push({ templateId: g.id, kind: 'GENEL', title: g.title, body: g.body, items: [] });
    }
    const ids = [...new Set(st.missing.map((m) => m.templateId!).filter(Boolean))];
    const tpls = ids.length ? await this.db.select().from(consentTemplates).where(inArray(consentTemplates.id, ids)) : [];
    for (const t of tpls) {
      out.push({ templateId: t.id, kind: 'ISLEM', title: t.title, body: t.body, items: st.missing.filter((m) => m.templateId === t.id).map((m) => ({ planItemId: m.planItemId, tooth: m.tooth, name: m.name })) });
    }
    return out;
  }

  async consentList(patientId: string): Promise<PortalConsents> {
    const signed = await this.db.select({ id: patientConsents.id, title: patientConsents.title, signedAt: patientConsents.signedAt }).from(patientConsents)
      .where(eq(patientConsents.patientId, patientId)).orderBy(desc(patientConsents.signedAt));
    return { pending: await this.pendingConsents(patientId), signed: signed.map((s) => ({ ...s, signedAt: s.signedAt.toISOString() })) };
  }

  /** Hasta yalnız kendisine bekleyen onamı, bekleyen kalemlerle imzalayabilir. */
  async signConsent(patientId: string, input: PortalConsentInput): Promise<PortalConsents> {
    const todo = (await this.pendingConsents(patientId)).find((t) => t.templateId === input.templateId);
    if (!todo) throw new ForbiddenException('Bu onam için imza beklenmiyor.');
    const allowed = new Set(todo.items.map((i) => i.planItemId));
    if (input.planItemIds.some((i) => !allowed.has(i))) throw new BadRequestException('Seçilen tedavi kalemleri bu onama ait değil.');
    const planItemIds = input.planItemIds.length ? input.planItemIds : [...allowed];
    const r = await this.consents.insert(patientId, { ...input, planItemIds }, null);
    await this.accessLog.log({ userId: null, patientId, action: 'portal:onam-imza', detail: r.detail });
    await this.formNotice(patientId, `"${todo.title}" onamını imzaladı`, '');
    return this.consentList(patientId);
  }

  // ── HP-07 tedavi sonrası bilgilendirme ──
  async aftercare(patientId: string, now = new Date()): Promise<PortalAftercare[]> {
    const since = new Date(now.getTime() - 180 * 86_400_000);
    const rows = await this.db.select({ id: patientConsents.id, title: patientConsents.title, text: patientConsents.aftercare, at: patientConsents.signedAt }).from(patientConsents)
      .where(and(eq(patientConsents.patientId, patientId), eq(patientConsents.kind, 'ISLEM'), gte(patientConsents.signedAt, since), sql`coalesce(${patientConsents.aftercare}, '') <> ''`))
      .orderBy(desc(patientConsents.signedAt));
    const items = rows.length ? await this.db.select({ c: consentItems.consentId, tooth: consentItems.tooth }).from(consentItems).where(inArray(consentItems.consentId, rows.map((r) => r.id))) : [];
    return rows.map((r) => ({ title: r.title, text: r.text!, date: r.at.toISOString(), teeth: items.filter((i) => i.c === r.id && i.tooth != null).map((i) => i.tooth!) }));
  }

  // ── yardımcılar ──
  private async staff(roles: ('ASISTAN' | 'YONETICI')[]): Promise<string[]> {
    return (await this.db.select({ id: users.id }).from(users).where(and(inArray(users.role, roles), eq(users.active, true)))).map((u) => u.id);
  }

  private async formNotice(patientId: string, what: string, extra: string) {
    const [p] = await this.db.select({ f: patients.firstName, l: patients.lastName }).from(patients).where(eq(patients.id, patientId));
    for (const u of await this.staff(['ASISTAN'])) {
      await this.notifications.notify(u, { kind: 'HASTA_FORM', title: 'Hasta portalı', body: `${p.f} ${p.l} ${what}${extra}.`, link: `hastalar/${patientId}` });
    }
  }
}

