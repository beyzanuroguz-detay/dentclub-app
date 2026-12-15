import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { PatientAccount } from '@dentclub/shared';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { examinations, patients, paymentAllocations, payments, planItems, planOptions, treatmentPlans, users } from '../src/db/schema';
import { PlansService } from '../src/plans/plans.service';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const today = new Date().toISOString().slice(0, 10);

/** DENT-64/65: muayene bazlı ücret, ödeme, dağıtım ve avans mahsubu. */
describe('muayene bazlı ödeme (DENT-64/65)', () => {
  let app: INestApplication;
  let db: Database;
  let tA: string, hekimId: string, pid: string, e1: string, e2: string, planA: string, planB: string;
  const ids: string[] = [];
  const api = () => request(app.getHttpServer());
  const as = () => ({ Authorization: `Bearer ${tA}` });
  const acc = async (): Promise<PatientAccount> => (await api().get(`/api/patients/${pid}/account`).set(as())).body;
  const exam = (a: PatientAccount, id: string) => a.exams.find((x) => x.examinationId === id)!;
  const plan = (a: PatientAccount, id: string) => a.plans.find((x) => x.planId === id)!;
  const pay = (body: object) => api().post(`/api/patients/${pid}/payments`).set(as()).send({ method: 'NAKIT', paidAt: today, ...body });
  const consistent = (a: PatientAccount) => {
    const debt = a.openingKurus + a.plans.reduce((n, p) => n + p.remainingKurus, 0);
    expect(a.remainingKurus).toBe(debt - a.advanceKurus);
    expect(a.exams.reduce((n, x) => n + x.remainingKurus, 0)).toBe(debt);
  };
  async function approvedPlan(title: string, kurus: number, examinationId: string) {
    const id = crypto.randomUUID();
    await db.insert(treatmentPlans).values({ id, rootId: id, patientId: pid, doctorId: hekimId, title, status: 'ONAYLANDI', examinationId });
    const [o] = await db.insert(planOptions).values({ planId: id, label: 'A', title }).returning();
    await db.update(treatmentPlans).set({ chosenOptionId: o.id }).where(eq(treatmentPlans.id, id));
    await db.insert(planItems).values({ optionId: o.id, name: title, unitKurus: kurus, qty: 1 });
    return id;
  }

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    const h = await hashPassword(pw);
    const u = await db.insert(users).values([
      { fullName: 'Dt. Muayene', email: `hm-${stamp}@test.local`, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan M', email: `am-${stamp}@test.local`, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    ids.push(...u.map((x) => x.id));
    hekimId = ids[0];
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Muayene', lastName: `Hasta${stamp}`, phone: '5330007768', source: 'KAPIDAN' }).returning();
    [{ id: e1 }] = await db.insert(examinations).values({ patientId: pid, doctorId: hekimId, complaint: 'Ağrı', findings: 'Çürük', createdAt: new Date(Date.now() - 20 * 86_400_000) }).returning();
    tA = (await api().post('/api/auth/login').send({ email: `am-${stamp}@test.local`, password: pw })).body.token;
  });

  afterAll(async () => {
    const pays = await db.select({ id: payments.id }).from(payments).where(eq(payments.patientId, pid));
    if (pays.length) await db.delete(paymentAllocations).where(inArray(paymentAllocations.paymentId, pays.map((x) => x.id)));
    await db.delete(payments).where(eq(payments.patientId, pid));
    await db.delete(treatmentPlans).where(eq(treatmentPlans.patientId, pid));
    await db.delete(examinations).where(eq(examinations.patientId, pid));
    await app.close();
  });

  it('ücret yokken "Ücret belirlenmedi", plan onaylanınca "Ödeme bekleniyor"', async () => {
    let a = await acc();
    expect(a.currentExamId).toBe(e1);
    expect(exam(a, e1).status).toBe('UCRET_YOK');
    planA = await approvedPlan('Kanal', 1_000_000, e1);
    a = await acc();
    expect(exam(a, e1)).toMatchObject({ status: 'BEKLENIYOR', totalKurus: 1_000_000, remainingKurus: 1_000_000, current: true });
  });

  it('kısmi ödeme kalanla birlikte; yeni muayene durumu devralmaz, önceki borç ayrı', async () => {
    expect((await pay({ amountKurus: 400_000, allocations: [{ planId: planA, amountKurus: 400_000 }] })).status).toBe(201);
    let a = await acc();
    expect(exam(a, e1)).toMatchObject({ status: 'KISMI', remainingKurus: 600_000 });
    [{ id: e2 }] = await db.insert(examinations).values({ patientId: pid, doctorId: hekimId, complaint: 'Kontrol', findings: 'Diş taşı' }).returning();
    a = await acc();
    expect(a.currentExamId).toBe(e2);
    expect(exam(a, e2)).toMatchObject({ status: 'UCRET_YOK', paidKurus: 0, current: true });
    expect(exam(a, e1)).toMatchObject({ status: 'KISMI', current: false });
    expect(a.previousDebtKurus).toBe(600_000);
    // Geçmiş ödeme yeni muayeneye taşınmaz.
    expect(a.payments.every((x) => x.examinationId === e1)).toBe(true);
    expect(await app.get(PlansService).resolveExam(pid, undefined)).toBe(e2);
    consistent(a);
  });

  it('bir ödeme birden fazla tedaviye dağıtılır; yalnız mevcut muayene ödenince "Ödemeler tamam"', async () => {
    planB = await approvedPlan('Temizlik', 300_000, e2);
    expect(exam(await acc(), e2).status).toBe('BEKLENIYOR');
    const r = await pay({ amountKurus: 500_000, allocations: [{ planId: planB, amountKurus: 300_000 }, { planId: planA, amountKurus: 200_000 }] });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ examinationId: e2, unallocatedKurus: 0 });
    expect(r.body.allocations).toHaveLength(2);
    const a = await acc();
    expect(exam(a, e2).status).toBe('TAMAM');
    expect(exam(a, e1)).toMatchObject({ status: 'KISMI', remainingKurus: 400_000 });
    expect(a.previousDebtKurus).toBe(400_000);
    consistent(a);
  });

  it('dağıtım tutarı ödemeyi ya da tedavinin kalanını aşamaz', async () => {
    expect((await pay({ amountKurus: 100_000, allocations: [{ planId: planA, amountKurus: 200_000 }] })).status).toBe(400);
    expect((await pay({ amountKurus: 900_000, allocations: [{ planId: planA, amountKurus: 900_000 }] })).status).toBe(400);
    expect((await pay({ amountKurus: 100_000, allocations: [{ planId: planA, amountKurus: 50_000 }, { planId: planA, amountKurus: 50_000 }] })).status).toBe(400);
  });

  it('plansız ödeme avanstır; yeni ödeme oluşmadan tedaviye mahsup edilir', async () => {
    const r = await pay({ amountKurus: 150_000 });
    expect(r.body).toMatchObject({ examinationId: e2, unallocatedKurus: 150_000, planId: null });
    let a = await acc();
    expect(a.advanceKurus).toBe(150_000);
    expect(exam(a, e2).advanceKurus).toBe(150_000);
    consistent(a);
    const count = (await db.select({ id: payments.id }).from(payments).where(eq(payments.patientId, pid))).length;
    expect((await api().post(`/api/payments/${r.body.id}/allocations`).set(as()).send({ allocations: [{ planId: planA, amountKurus: 200_000 }] })).status).toBe(400);
    const m = await api().post(`/api/payments/${r.body.id}/allocations`).set(as()).send({ allocations: [{ planId: planA, amountKurus: 150_000 }] });
    expect(m.status).toBe(201);
    expect(m.body).toMatchObject({ unallocatedKurus: 0, planId: planA, examinationId: e2 });
    expect((await db.select({ id: payments.id }).from(payments).where(eq(payments.patientId, pid))).length).toBe(count);
    a = await acc();
    expect(a.advanceKurus).toBe(0);
    expect(plan(a, planA).remainingKurus).toBe(250_000);
    consistent(a);
  });

  it('eski istemci (yalnız planId): kalan kadar plana, fazlası avansa', async () => {
    const r = await pay({ planId: planA, amountKurus: 300_000 });
    expect(r.status).toBe(201);
    expect(r.body.allocations[0].amountKurus).toBe(250_000);
    expect(r.body.unallocatedKurus).toBe(50_000);
    const a = await acc();
    expect(exam(a, e1).status).toBe('TAMAM');
    expect(a.previousDebtKurus).toBe(0);
    expect(a.advanceKurus).toBe(50_000);
    consistent(a);
  });

  it('iptal ve iade borç ve durumları günceller', async () => {
    const before = await acc();
    const split = before.payments.find((x) => x.allocations.length === 2)!;
    expect((await api().post(`/api/payments/${split.id}/cancel`).set(as()).send({ reason: 'Hatalı kayıt' })).status).toBe(201);
    let a = await acc();
    expect(exam(a, e2)).toMatchObject({ status: 'BEKLENIYOR', remainingKurus: 300_000 });
    expect(exam(a, e1)).toMatchObject({ status: 'KISMI', remainingKurus: 200_000 });
    expect(a.previousDebtKurus).toBe(200_000);
    consistent(a);
    expect((await pay({ amountKurus: 100_000, refund: true, allocations: [{ planId: planB, amountKurus: 100_000 }] })).status).toBe(400);
    expect((await pay({ amountKurus: 100_000, refund: true, allocations: [{ planId: planA, amountKurus: 100_000 }] })).status).toBe(201);
    a = await acc();
    expect(exam(a, e1)).toMatchObject({ status: 'KISMI', remainingKurus: 300_000 });
    consistent(a);
  });
});
