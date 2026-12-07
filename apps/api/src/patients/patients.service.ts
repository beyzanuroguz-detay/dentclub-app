import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  anamnesisDue,
  hasPermission,
  PATIENT_SOURCES,
  visitStateOf,
  type AppointmentStatus,
  type InstitutionView,
  type PatientDetail,
  type PatientListItem,
  type PatientPage,
  type PatientSummary,
  type Role,
} from '@dentclub/shared';
import { and, asc, count, desc, eq, ilike, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { AppointmentsService, latestCritical, PATIENT_ID } from '../appointments/appointments.service';
import type { AuthUser } from '../auth/decorators';
import { clinicDayRange, clinicToday } from '../common/clinic-time';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { appointments, institutions, patients, users } from '../db/schema';
import type { InstitutionInput, KvkkInput, ListQuery, PatientInputParsed } from './patient.schema';

export const quickPatientSchema = z.object({
  firstName: z.string().trim().min(1, 'Ad gerekli'),
  lastName: z.string().trim().min(1, 'Soyad gerekli'),
  phone: z
    .string()
    .transform((v) => v.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, ''))
    .pipe(z.string().length(10, 'Telefon 10 haneli olmalı (5XX XXX XX XX)')),
  nationalId: z
    .string()
    .trim()
    .regex(/^\d{11}$/, 'TC kimlik no 11 haneli olmalı')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  source: z.enum(PATIENT_SOURCES, { message: 'Hastanın kliniği nereden duyduğu seçilmeli' }),
  referredBy: z.string().trim().optional(),
});
export type QuickPatientInput = z.infer<typeof quickPatientSchema>;

const noShowCount = sql<number>`(
  select count(*)::int from ${appointments} a
  where a.patient_id = ${PATIENT_ID} and a.status = 'GELMEDI'
)`;

const nameSearch = (term: string): SQL | undefined => {
  const t = term.trim();
  if (t.length < 2) return undefined;
  const digits = t.replace(/\D/g, '');
  if (digits.length >= 3 && /^[\d\s+()-]+$/.test(t)) {
    return or(ilike(patients.phone, `%${digits}%`), ilike(patients.nationalId, `${digits}%`));
  }
  if (/\d/.test(t) && !/\s/.test(t)) {
    // Harf + rakam: pasaport no ya da adla birlikte numara
    return or(ilike(patients.passportNo, `%${t}%`), ilike(patients.lastName, `%${t}%`), ilike(patients.firstName, `%${t}%`));
  }
  const words = t.split(/\s+/).filter(Boolean);
  return and(...words.map((w) => or(ilike(patients.firstName, `%${w}%`), ilike(patients.lastName, `%${w}%`))));
};

@Injectable()
export class PatientsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
    private readonly appointmentsService: AppointmentsService,
  ) {}

  /** Ad, soyad, telefon ya da TC ile arama. En fazla 10 sonuç. */
  async search(q: string, userId: string): Promise<PatientSummary[]> {
    const where = nameSearch(q);
    if (!where) return [];
    const rows = await this.db
      .select({
        id: patients.id,
        firstName: patients.firstName,
        lastName: patients.lastName,
        phone: patients.phone,
        nationalId: patients.nationalId,
        noShowCount,
      })
      .from(patients)
      .where(where)
      .limit(10);
    await this.accessLog.log({ userId, action: 'hasta:ara', detail: `${rows.length} sonuç` });
    return rows;
  }

  /** K-01: sayfalı hasta listesi; bugünkü statü, son ve sıradaki ziyaret ile. */
  async list(query: ListQuery, userId: string, now = new Date()): Promise<PatientPage> {
    const today = clinicDayRange(clinicToday(now));
    const todayStatuses = sql<AppointmentStatus[]>`coalesce((
      select array_agg(a.status::text) from ${appointments} a
      where a.patient_id = ${PATIENT_ID} and a.starts_at >= ${today.from.toISOString()} and a.starts_at < ${today.to.toISOString()}
    ), '{}')`;
    const conds: (SQL | undefined)[] = [nameSearch(query.q)];
    if (query.filter === 'kvkk-eksik') conds.push(isNull(patients.kvkkConsentAt));
    if (query.filter === 'bugun') {
      conds.push(sql`exists (select 1 from ${appointments} a where a.patient_id = ${PATIENT_ID}
        and a.starts_at >= ${today.from.toISOString()} and a.starts_at < ${today.to.toISOString()} and a.status <> 'IPTAL')`);
    }
    const where = and(...conds);
    const [{ total }] = await this.db.select({ total: count() }).from(patients).where(where);
    const rows = await this.db
      .select({
        id: patients.id,
        firstName: patients.firstName,
        lastName: patients.lastName,
        phone: patients.phone,
        nationalId: patients.nationalId,
        birthDate: patients.birthDate,
        kvkkAt: patients.kvkkConsentAt,
        noShowCount,
        todayStatuses,
        alerts: latestCritical,
        lastVisit: sql<string | null>`(select max(a.starts_at) from ${appointments} a where a.patient_id = ${PATIENT_ID} and a.status = 'TAMAMLANDI')`,
        nextVisit: sql<string | null>`(select min(a.starts_at) from ${appointments} a where a.patient_id = ${PATIENT_ID} and a.starts_at > ${now.toISOString()} and a.status in ('PLANLANDI','ONAYLANDI'))`,
      })
      .from(patients)
      .where(where)
      .orderBy(asc(patients.lastName), asc(patients.firstName))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    await this.accessLog.log({ userId, action: 'hasta:listele', detail: `sayfa ${query.page}, ${rows.length} kayıt` });
    const iso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null);
    const items: PatientListItem[] = rows.map((r) => ({
      id: r.id,
      firstName: r.firstName,
      lastName: r.lastName,
      phone: r.phone,
      nationalId: r.nationalId,
      noShowCount: r.noShowCount,
      birthDate: r.birthDate,
      kvkk: r.kvkkAt !== null,
      lastVisit: iso(r.lastVisit),
      nextVisit: iso(r.nextVisit),
      visitState: visitStateOf(r.todayStatuses),
      alerts: r.alerts,
    }));
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  /** K-02: hasta kartı. Kurum bilgisi yalnız kurum:oku yetkisinde döner. */
  async detail(id: string, user: AuthUser, now = new Date()): Promise<PatientDetail> {
    const [row] = await this.db
      .select({
        p: patients,
        institutionName: institutions.name,
        consentBy: users.fullName,
        noShowCount,
        alerts: latestCritical,
        anamnesisAt: sql<string | null>`(select max(ar.created_at) from anamnesis_records ar where ar.patient_id = ${PATIENT_ID})`,
      })
      .from(patients)
      .leftJoin(institutions, eq(institutions.id, patients.institutionId))
      .leftJoin(users, eq(users.id, patients.kvkkConsentById))
      .where(eq(patients.id, id));
    if (!row) throw new NotFoundException('Hasta bulunamadı.');
    const history = await this.appointmentsService.listForPatient(id);
    const today = clinicToday(now);
    const { from, to } = clinicDayRange(today);
    const todayStatuses = history
      .filter((a) => new Date(a.startsAt) >= from && new Date(a.startsAt) < to)
      .map((a) => a.status);
    await this.accessLog.log({ userId: user.id, patientId: id, action: 'hasta:goruntule' });
    const p = row.p;
    const canSeeInstitution = hasPermission(user.role as Role, 'kurum:oku');
    return {
      id: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      nationalId: p.nationalId,
      passportNo: p.passportNo,
      nationality: p.nationality,
      preferredLanguage: p.preferredLanguage,
      birthDate: p.birthDate,
      phone: p.phone,
      email: p.email,
      address: p.address,
      billingTitle: p.billingTitle,
      billingTaxNo: p.billingTaxNo,
      billingAddress: p.billingAddress,
      guardianName: p.guardianName,
      guardianPhone: p.guardianPhone,
      institution: canSeeInstitution && p.institutionId ? { id: p.institutionId, name: row.institutionName! } : null,
      source: p.source,
      referredBy: p.referredBy,
      note: p.note,
      kvkk: p.kvkkConsentAt ? { at: p.kvkkConsentAt.toISOString(), by: row.consentBy, hasSignature: !!p.kvkkSignature } : null,
      marketingConsent: p.marketingConsent,
      noShowCount: row.noShowCount,
      visitState: visitStateOf(todayStatuses),
      alerts: row.alerts,
      anamnesisDue: anamnesisDue(row.anamnesisAt ? new Date(row.anamnesisAt).toISOString() : null, now),
      appointments: history,
      createdAt: p.createdAt.toISOString(),
    };
  }

  /** K-03: tam kayıt. */
  async create(input: PatientInputParsed, user: AuthUser): Promise<PatientDetail> {
    this.guardInstitution(input, user);
    await this.assertUnique(input);
    const [p] = await this.db.insert(patients).values(this.values(input, user)).returning({ id: patients.id });
    await this.accessLog.log({ userId: user.id, patientId: p.id, action: 'hasta:olustur' });
    return this.detail(p.id, user);
  }

  async update(id: string, input: PatientInputParsed, user: AuthUser): Promise<PatientDetail> {
    const [existing] = await this.db.select({ institutionId: patients.institutionId }).from(patients).where(eq(patients.id, id));
    if (!existing) throw new NotFoundException('Hasta bulunamadı.');
    this.guardInstitution(input, user);
    await this.assertUnique(input, id);
    const values = this.values(input, user);
    // Kurumu göremeyen rol kaydederken mevcut kurum bağlantısı korunur.
    if (!hasPermission(user.role as Role, 'kurum:oku')) values.institutionId = existing.institutionId;
    await this.db.update(patients).set(values).where(eq(patients.id, id));
    await this.accessLog.log({ userId: user.id, patientId: id, action: 'hasta:guncelle' });
    return this.detail(id, user);
  }

  /** KVKK aydınlatma + açık rıza imzası; ticari ileti izni ayrı tutulur. */
  async recordConsent(id: string, input: KvkkInput, user: AuthUser): Promise<PatientDetail> {
    const res = await this.db
      .update(patients)
      .set({ kvkkConsentAt: new Date(), kvkkConsentById: user.id, kvkkSignature: input.signature, marketingConsent: input.marketingConsent })
      .where(eq(patients.id, id))
      .returning({ id: patients.id });
    if (!res.length) throw new NotFoundException('Hasta bulunamadı.');
    await this.accessLog.log({
      userId: user.id,
      patientId: id,
      action: 'hasta:kvkk-onay',
      detail: input.marketingConsent ? 'ticari ileti: evet' : 'ticari ileti: hayır',
    });
    return this.detail(id, user);
  }

  async signature(id: string, user: AuthUser): Promise<{ signature: string | null }> {
    const [row] = await this.db.select({ s: patients.kvkkSignature }).from(patients).where(eq(patients.id, id));
    if (!row) throw new NotFoundException('Hasta bulunamadı.');
    await this.accessLog.log({ userId: user.id, patientId: id, action: 'hasta:kvkk-imza-goruntule' });
    return { signature: row.s };
  }

  /** Randevu ekranından hızlı kayıt. Aynı TC ya da telefonla kayıt varsa 409 ile mevcut kaydı döner. */
  async quickCreate(input: QuickPatientInput, userId: string): Promise<PatientSummary> {
    const dupes = await this.db
      .select({ id: patients.id, firstName: patients.firstName, lastName: patients.lastName, phone: patients.phone, nationalId: patients.nationalId, noShowCount })
      .from(patients)
      .where(
        or(
          input.nationalId ? eq(patients.nationalId, input.nationalId) : undefined,
          and(eq(patients.phone, input.phone), ilike(patients.lastName, input.lastName)),
        ),
      )
      .limit(1);
    if (dupes.length) {
      throw new ConflictException({ message: 'Bu hasta zaten kayıtlı.', existing: dupes[0] });
    }
    const [p] = await this.db
      .insert(patients)
      .values({
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        nationalId: input.nationalId ?? null,
        source: input.source,
        referredBy: input.referredBy || null,
      })
      .returning();
    await this.accessLog.log({ userId, patientId: p.id, action: 'hasta:olustur' });
    return { id: p.id, firstName: p.firstName, lastName: p.lastName, phone: p.phone, nationalId: p.nationalId, noShowCount: 0 };
  }

  // ── Kurumlar (gizli: yalnız kurum:oku) ──────────────────────────────

  async institutions(): Promise<InstitutionView[]> {
    return this.db
      .select({
        id: institutions.id,
        name: institutions.name,
        note: institutions.note,
        active: institutions.active,
        patientCount: sql<number>`(select count(*)::int from ${patients} where patients.institution_id = institutions.id)`,
      })
      .from(institutions)
      .orderBy(desc(institutions.active), asc(institutions.name));
  }

  async saveInstitution(input: InstitutionInput, userId: string, id?: string): Promise<InstitutionView> {
    const [dupe] = await this.db
      .select({ id: institutions.id })
      .from(institutions)
      .where(and(ilike(institutions.name, input.name), id ? ne(institutions.id, id) : undefined));
    if (dupe) throw new ConflictException('Bu adla bir kurum zaten var.');
    let savedId = id;
    if (id) {
      const r = await this.db.update(institutions).set(input).where(eq(institutions.id, id)).returning({ id: institutions.id });
      if (!r.length) throw new NotFoundException('Kurum bulunamadı.');
    } else {
      [{ id: savedId }] = await this.db.insert(institutions).values(input).returning({ id: institutions.id });
    }
    await this.accessLog.log({ userId, action: id ? 'kurum:guncelle' : 'kurum:olustur', detail: input.name });
    return (await this.institutions()).find((i) => i.id === savedId)!;
  }

  // ── yardımcılar ──────────────────────────────────────────────────────

  private guardInstitution(input: PatientInputParsed, user: AuthUser) {
    if (input.institutionId && !hasPermission(user.role as Role, 'kurum:oku')) {
      throw new ForbiddenException('Kurum bilgisini yalnız yönetici girebilir.');
    }
  }

  private async assertUnique(input: PatientInputParsed, exceptId?: string) {
    const ors = [
      input.nationalId ? eq(patients.nationalId, input.nationalId) : undefined,
      input.passportNo ? eq(patients.passportNo, input.passportNo) : undefined,
    ].filter(Boolean) as SQL[];
    if (!ors.length) return;
    const [dupe] = await this.db
      .select({ id: patients.id, firstName: patients.firstName, lastName: patients.lastName, phone: patients.phone, nationalId: patients.nationalId, noShowCount })
      .from(patients)
      .where(and(or(...ors), exceptId ? ne(patients.id, exceptId) : undefined))
      .limit(1);
    if (dupe) throw new ConflictException({ message: 'Bu kimlik numarasıyla kayıtlı bir hasta var.', existing: dupe });
  }

  private values(input: PatientInputParsed, _user: AuthUser) {
    return {
      firstName: input.firstName,
      lastName: input.lastName,
      nationalId: input.nationalId,
      passportNo: input.passportNo,
      nationality: input.nationality,
      preferredLanguage: input.preferredLanguage,
      birthDate: input.birthDate,
      phone: input.phone,
      email: input.email,
      address: input.address,
      billingTitle: input.billingTitle,
      billingTaxNo: input.billingTaxNo,
      billingAddress: input.billingAddress,
      guardianName: input.guardianName,
      guardianPhone: input.guardianPhone,
      institutionId: input.institutionId ?? null,
      source: input.source,
      referredBy: input.referredBy,
      note: input.note,
    };
  }
}
