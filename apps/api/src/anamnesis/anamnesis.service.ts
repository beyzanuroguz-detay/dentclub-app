import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  ANAMNESIS_ALLERGIES,
  ANAMNESIS_DISEASES,
  ANAMNESIS_INFECTIONS,
  ANAMNESIS_MED_FLAGS,
  anamnesisDue,
  criticalAlerts,
  HABIT_LEVELS,
  hasPermission,
  PREGNANCY_STATES,
  type AnamnesisData,
  type AnamnesisView,
  type Role,
} from '@dentclub/shared';
import { and, desc, eq, gte, max } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthUser } from '../auth/decorators';
import { clinicDayRange, clinicToday } from '../common/clinic-time';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { alertOverrides, anamnesisRecords, patients, users } from '../db/schema';

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const text = (max: number) => z.string().trim().max(max).default('');
const uniq = <T extends z.ZodType>(item: T) => z.array(item).default([]).transform((a) => [...new Set(a)]);

export const anamnesisSchema = z
  .object({
    diseases: uniq(z.enum(keys(ANAMNESIS_DISEASES))),
    diseasesOther: text(500),
    medications: text(1000),
    medFlags: uniq(z.enum(keys(ANAMNESIS_MED_FLAGS))),
    pregnancy: z.enum(keys(PREGNANCY_STATES)).default('YOK'),
    pregnancyWeek: z.number().int().min(1).max(42).nullable().default(null),
    infections: uniq(z.enum(keys(ANAMNESIS_INFECTIONS))),
    allergies: uniq(z.enum(keys(ANAMNESIS_ALLERGIES))),
    allergiesOther: text(500),
    surgeries: text(1000),
    smoking: z.enum(keys(HABIT_LEVELS)).default('YOK'),
    cigarettesPerDay: z.number().int().min(0).max(100).nullable().default(null),
    alcohol: z.enum(keys(HABIT_LEVELS)).default('YOK'),
    notes: text(2000),
  })
  .transform((d) => ({
    ...d,
    pregnancyWeek: d.pregnancy === 'GEBE' ? d.pregnancyWeek : null,
    cigarettesPerDay: d.smoking === 'YOK' ? null : d.cigarettesPerDay,
  }));

export const overrideSchema = z.object({ reason: z.string().trim().min(5, 'Gerekçe en az 5 karakter olmalı').max(500) });

@Injectable()
export class AnamnesisService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
  ) {}

  async get(patientId: string, user: AuthUser, now = new Date()): Promise<AnamnesisView> {
    await this.assertPatient(patientId);
    const rows = await this.db
      .select({ r: anamnesisRecords, by: users.fullName })
      .from(anamnesisRecords)
      .leftJoin(users, eq(users.id, anamnesisRecords.createdById))
      .where(eq(anamnesisRecords.patientId, patientId))
      .orderBy(desc(anamnesisRecords.version));
    const [ov] = await this.db
      .select({ by: users.fullName, reason: alertOverrides.reason, at: alertOverrides.at })
      .from(alertOverrides)
      .innerJoin(users, eq(users.id, alertOverrides.userId))
      .where(
        and(
          eq(alertOverrides.patientId, patientId),
          eq(alertOverrides.userId, user.id),
          gte(alertOverrides.at, clinicDayRange(clinicToday(now)).from),
        ),
      )
      .orderBy(desc(alertOverrides.at))
      .limit(1);
    await this.accessLog.log({ userId: user.id, patientId, action: 'anamnez:goruntule' });
    const head = rows[0];
    return {
      current: head ? { version: head.r.version, data: head.r.data as AnamnesisData, critical: head.r.critical, by: head.by, at: head.r.createdAt.toISOString() } : null,
      history: rows.map(({ r, by }) => ({ version: r.version, critical: r.critical, by, at: r.createdAt.toISOString() })),
      due: anamnesisDue(head?.r.createdAt.toISOString() ?? null, now),
      overriddenToday: ov ? { by: ov.by, reason: ov.reason, at: ov.at.toISOString() } : null,
    };
  }

  async version(patientId: string, version: number, user: AuthUser) {
    const [row] = await this.db
      .select({ r: anamnesisRecords, by: users.fullName })
      .from(anamnesisRecords)
      .leftJoin(users, eq(users.id, anamnesisRecords.createdById))
      .where(and(eq(anamnesisRecords.patientId, patientId), eq(anamnesisRecords.version, version)));
    if (!row) throw new NotFoundException('Bu sürüm bulunamadı.');
    await this.accessLog.log({ userId: user.id, patientId, action: 'anamnez:surum-goruntule', detail: `v${version}` });
    return { version: row.r.version, data: row.r.data as AnamnesisData, critical: row.r.critical, by: row.by, at: row.r.createdAt.toISOString() };
  }

  /** Her kayıt yeni sürüm açar; kritik uyarılar ortak kuraldan türetilir. */
  async save(patientId: string, data: AnamnesisData, user: AuthUser, now = new Date()): Promise<AnamnesisView> {
    await this.assertPatient(patientId);
    const critical = criticalAlerts(data);
    const version = await this.db.transaction(async (tx) => {
      // Aynı anda iki kayıt gelirse benzersiz indeks ikincisini reddeder.
      const [{ v }] = await tx.select({ v: max(anamnesisRecords.version) }).from(anamnesisRecords).where(eq(anamnesisRecords.patientId, patientId));
      const next = (v ?? 0) + 1;
      await tx.insert(anamnesisRecords).values({ patientId, version: next, data, critical, createdById: user.id });
      return next;
    });
    await this.accessLog.log({ userId: user.id, patientId, action: 'anamnez:guncelle', detail: `v${version}, ${critical.length} kritik uyarı` });
    return this.get(patientId, user, now);
  }

  /** Hekim kritik uyarıyı gerekçe yazarak geçer; gerekçe hem tabloya hem erişim loguna yazılır. */
  async override(patientId: string, reason: string, user: AuthUser, now = new Date()): Promise<AnamnesisView> {
    if (!hasPermission(user.role as Role, 'seans:onayla')) throw new ForbiddenException('Uyarıyı yalnız hekim geçebilir.');
    await this.assertPatient(patientId);
    const [last] = await this.db
      .select({ v: anamnesisRecords.version })
      .from(anamnesisRecords)
      .where(eq(anamnesisRecords.patientId, patientId))
      .orderBy(desc(anamnesisRecords.version))
      .limit(1);
    await this.db.insert(alertOverrides).values({ patientId, userId: user.id, anamnesisVersion: last?.v ?? null, reason });
    await this.accessLog.log({ userId: user.id, patientId, action: 'anamnez:uyari-gecildi', detail: reason });
    return this.get(patientId, user, now);
  }

  private async assertPatient(id: string) {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, id));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
  }
}
