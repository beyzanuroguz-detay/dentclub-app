import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { isValidTooth, type DentalChartView, type ExaminationView, type ToothRecordView, type ToothStatus, type ToothSurface } from '@dentclub/shared';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { examinations, patients, toothRecords, users } from '../db/schema';
import type { ExaminationParsed, ToothRecordParsed } from './dental.schema';

const author = alias(users, 'author');
const doctor = alias(users, 'doctor');

type RecordRow = typeof toothRecords.$inferSelect & { by: string | null };
const toView = (r: RecordRow): ToothRecordView => ({
  id: r.id,
  tooth: r.tooth,
  kind: r.kind,
  status: r.status as ToothStatus,
  surfaces: r.surfaces as ToothSurface[],
  material: r.material,
  note: r.note,
  examinationId: r.examinationId,
  by: r.by,
  at: r.createdAt.toISOString(),
  closedAt: r.closedAt?.toISOString() ?? null,
});

@Injectable()
export class DentalService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
  ) {}

  /** M-02: şema için açık kayıtlar ve muayene listesi. */
  async chart(patientId: string, user: AuthUser): Promise<DentalChartView> {
    await this.assertPatient(patientId);
    const records = await this.records(and(eq(toothRecords.patientId, patientId), isNull(toothRecords.closedAt)));
    const exams = await this.db
      .select({ e: examinations, doctorName: doctor.fullName })
      .from(examinations)
      .innerJoin(doctor, eq(doctor.id, examinations.doctorId))
      .where(eq(examinations.patientId, patientId))
      .orderBy(desc(examinations.createdAt));
    await this.accessLog.log({ userId: user.id, patientId, action: 'sema:goruntule' });
    return {
      records,
      examinations: exams.map(({ e, doctorName }) => ({
        id: e.id,
        at: e.createdAt.toISOString(),
        doctor: { id: e.doctorId, name: doctorName },
        complaint: e.complaint,
        findings: e.findings,
        note: e.note,
      })),
    };
  }

  /** M-03: bir dişin tüm geçmişi (kapatılanlar dahil), yeniden eskiye. */
  async tooth(patientId: string, tooth: number, user: AuthUser): Promise<ToothRecordView[]> {
    if (!isValidTooth(tooth)) throw new BadRequestException('Geçersiz FDI diş numarası.');
    await this.assertPatient(patientId);
    const list = await this.records(and(eq(toothRecords.patientId, patientId), eq(toothRecords.tooth, tooth)), 'desc');
    await this.accessLog.log({ userId: user.id, patientId, action: 'dis:goruntule', detail: String(tooth) });
    return list;
  }

  /** M-01: muayene kaydı; işaretlenen dişler muayeneye bağlanır. */
  async createExamination(patientId: string, input: ExaminationParsed, user: AuthUser): Promise<ExaminationView> {
    await this.assertPatient(patientId);
    const examId = await this.db.transaction(async (tx) => {
      const [e] = await tx
        .insert(examinations)
        .values({ patientId, doctorId: user.id, complaint: input.complaint, findings: input.findings, note: input.note })
        .returning({ id: examinations.id });
      if (input.records.length) {
        await tx.insert(toothRecords).values(input.records.map((r) => ({ ...r, patientId, examinationId: e.id, createdById: user.id })));
      }
      return e.id;
    });
    await this.accessLog.log({ userId: user.id, patientId, action: 'muayene:olustur', detail: `${input.records.length} diş kaydı` });
    return this.examination(examId, user);
  }

  async examination(id: string, user: AuthUser): Promise<ExaminationView> {
    const [row] = await this.db
      .select({ e: examinations, doctorName: doctor.fullName })
      .from(examinations)
      .innerJoin(doctor, eq(doctor.id, examinations.doctorId))
      .where(eq(examinations.id, id));
    if (!row) throw new NotFoundException('Muayene bulunamadı.');
    const records = await this.records(eq(toothRecords.examinationId, id));
    await this.accessLog.log({ userId: user.id, patientId: row.e.patientId, action: 'muayene:goruntule' });
    return {
      id: row.e.id,
      at: row.e.createdAt.toISOString(),
      doctor: { id: row.e.doctorId, name: row.doctorName },
      complaint: row.e.complaint,
      findings: row.e.findings,
      note: row.e.note,
      records,
    };
  }

  /** Şemadan tek kayıt (muayeneye bağlı olmadan). */
  async addRecord(patientId: string, input: ToothRecordParsed, user: AuthUser): Promise<ToothRecordView> {
    await this.assertPatient(patientId);
    const [r] = await this.db.insert(toothRecords).values({ ...input, patientId, createdById: user.id }).returning({ id: toothRecords.id });
    await this.accessLog.log({ userId: user.id, patientId, action: 'dis:kayit-ekle', detail: `${input.tooth} ${input.kind} ${input.status}` });
    return (await this.records(eq(toothRecords.id, r.id)))[0];
  }

  /** Kaydı kapatır (ör. çürük dolduruldu). Silinmez; diş geçmişinde görünür. */
  async closeRecord(id: string, user: AuthUser): Promise<ToothRecordView> {
    const [r] = await this.db
      .update(toothRecords)
      .set({ closedAt: new Date(), closedById: user.id })
      .where(and(eq(toothRecords.id, id), isNull(toothRecords.closedAt)))
      .returning({ id: toothRecords.id, patientId: toothRecords.patientId, tooth: toothRecords.tooth });
    if (!r) throw new NotFoundException('Açık diş kaydı bulunamadı.');
    await this.accessLog.log({ userId: user.id, patientId: r.patientId, action: 'dis:kayit-kapat', detail: String(r.tooth) });
    return (await this.records(eq(toothRecords.id, id)))[0];
  }

  private async records(where: ReturnType<typeof and>, order: 'asc' | 'desc' = 'asc'): Promise<ToothRecordView[]> {
    const rows = await this.db
      .select({ r: toothRecords, by: author.fullName })
      .from(toothRecords)
      .leftJoin(author, eq(author.id, toothRecords.createdById))
      .where(where)
      .orderBy(asc(toothRecords.tooth), order === 'asc' ? asc(toothRecords.createdAt) : desc(toothRecords.createdAt));
    return rows.map(({ r, by }) => toView({ ...r, by }));
  }

  private async assertPatient(id: string) {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, id));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
  }
}


