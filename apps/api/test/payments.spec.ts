import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { allocateInstallments, splitInstallments } from '@dentclub/shared';
import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { notifications, patients, paymentPlans, payments, planItems, planOptions, treatmentPlans, users } from '../src/db/schema';
import { PaymentsService } from '../src/payments/payments.service';

const stamp = Date.now();
const pw = 'Test-sifre-1';

describe('ödeme ve taksit (DENT-16)', () => {
  let app: INestApplication;
  let db: Database;
  let tH: string, tA: string, hekimId: string, asistId: string, pid: string, planId: string;
  const ids: string[] = [];
  const api = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    const h = await hashPassword(pw);
    const u = await db.insert(users).values([
      { fullName: 'Dt. Ödeme', email: `ho-${stamp}@test.local`, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan Ö', email: `ao-${stamp}@test.local`, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    ids.push(...u.map((x) => x.id));
    [hekimId, asistId] = ids;
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Ödeme', lastName: `Hasta${stamp}`, phone: '5330007767', source: 'KAPIDAN' }).returning();
    planId = crypto.randomUUID();
    await db.insert(treatmentPlans).values({ id: planId, rootId: planId, patientId: pid, doctorId: hekimId, title: 'İmplant', status: 'ONAYLANDI' });
    const [o] = await db.insert(planOptions).values({ planId, label: 'A', title: 'İmplant' }).returning();
    await db.update(treatmentPlans).set({ chosenOptionId: o.id }).where(eq(treatmentPlans.id, planId));
    await db.insert(planItems).values({ optionId: o.id, name: 'İmplant', unitKurus: 3_000_000, qty: 1 });
    tH = (await api().post('/api/auth/login').send({ email: `ho-${stamp}@test.local`, password: pw })).body.token;
    tA = (await api().post('/api/auth/login').send({ email: `ao-${stamp}@test.local`, password: pw })).body.token;
  });

  afterAll(async () => {
    await db.delete(notifications).where(inArray(notifications.userId, ids));
    await db.delete(payments).where(eq(payments.patientId, pid));
    await db.delete(treatmentPlans).where(eq(treatmentPlans.patientId, pid));
    await app.close();
  });

  it('taksit bölme ve dağıtım', () => {
    const s = splitInstallments(1_000_000, 3, '2027-01-31');
    expect(s.map((x) => x.dueDate)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect(s.reduce((n, x) => n + x.amountKurus, 0)).toBe(1_000_000);
    const a = allocateInstallments(0, s, 500_000, '2027-03-01');
    expect(a.map((x) => x.status)).toEqual(['ODENDI', 'GECIKTI', 'BEKLIYOR']);
  });

  it('ödeme planı kurulur, tutarsız plan reddedilir; hekim tahsilat giremez', async () => {
    const bad = await api().put(`/api/plans/${planId}/payment-plan`).set(as(tA)).send({ type: 'TAKSIT', downKurus: 1_000_000, installments: [{ dueDate: '2026-01-01', amountKurus: 100 }] });
    expect(bad.status).toBe(400);
    const ok = await api().put(`/api/plans/${planId}/payment-plan`).set(as(tA)).send({
      type: 'TAKSIT', downKurus: 1_000_000,
      installments: [{ dueDate: '2026-01-10', amountKurus: 1_000_000 }, { dueDate: '2099-01-10', amountKurus: 1_000_000 }],
    });
    expect(ok.status).toBe(200);
    expect(ok.body.installments).toHaveLength(2);
    expect((await api().post(`/api/patients/${pid}/payments`).set(as(tH)).send({ planId, amountKurus: 100, method: 'NAKIT', paidAt: '2026-01-01' })).status).toBe(403);
  });

  it('tahsilat hesabı düşürür; peşinattan sonra ilk taksit gecikir, uyarı bir kez gider', async () => {
    const p = await api().post(`/api/patients/${pid}/payments`).set(as(tA)).send({ planId, amountKurus: 1_000_000, method: 'MAIL_ORDER', cardInstallments: 6, paidAt: '2026-01-05' });
    expect(p.status).toBe(201);
    expect(p.body.cardInstallments).toBe(6);
    const acc = (await api().get(`/api/patients/${pid}/account`).set(as(tH))).body;
    expect(acc).toMatchObject({ totalKurus: 3_000_000, paidKurus: 1_000_000, remainingKurus: 2_000_000, lateKurus: 1_000_000 });
    const ov = (await api().get('/api/payments/overview').set(as(tH))).body;
    expect(ov.late.some((d: { planId: string }) => d.planId === planId)).toBe(true);
    const svc = app.get(PaymentsService);
    expect((await svc.runAlerts()).installments).toBeGreaterThanOrEqual(1);
    await svc.runAlerts();
    const n = await db.select().from(notifications).where(and(inArray(notifications.userId, [hekimId, asistId]), eq(notifications.kind, 'ODEME_GECIKME')));
    expect(n).toHaveLength(2);
    expect(n[0].body).not.toMatch(/₺/);
  });

  it('iptal edilen ödeme hesaptan düşer', async () => {
    const p = await api().post(`/api/patients/${pid}/payments`).set(as(tA)).send({ planId, amountKurus: 1_000_000, method: 'NAKIT', paidAt: '2026-01-06' });
    expect((await api().post(`/api/payments/${p.body.id}/cancel`).set(as(tA)).send({ reason: 'yok' })).status).toBe(400);
    expect((await api().post(`/api/payments/${p.body.id}/cancel`).set(as(tA)).send({ reason: 'Yanlış hasta' })).status).toBe(201);
    expect((await api().get(`/api/patients/${pid}/account`).set(as(tA))).body.paidKurus).toBe(1_000_000);
  });

  it('plan revize edilip yeniden onaylanınca ödemeler ve ödeme planı yeni sürümde sayılır', async () => {
    const before = (await api().get(`/api/patients/${pid}/account`).set(as(tA))).body;
    const v2 = crypto.randomUUID();
    await db.update(treatmentPlans).set({ status: 'REVIZE' }).where(eq(treatmentPlans.id, planId));
    await db.insert(treatmentPlans).values({ id: v2, rootId: planId, version: 2, patientId: pid, doctorId: hekimId, title: 'İmplant v2', status: 'ONAYLANDI' });
    const [o] = await db.insert(planOptions).values({ planId: v2, label: 'A', title: 'İmplant' }).returning();
    await db.update(treatmentPlans).set({ chosenOptionId: o.id }).where(eq(treatmentPlans.id, v2));
    await db.insert(planItems).values({ optionId: o.id, name: 'İmplant', unitKurus: 3_000_000, qty: 1 });
    await db.update(paymentPlans).set({ planId: v2 }).where(eq(paymentPlans.planId, planId));
    const acc = (await api().get(`/api/patients/${pid}/account`).set(as(tA))).body;
    expect(acc.plans).toHaveLength(1);
    expect(acc.plans[0].paidKurus).toBe(before.plans[0].paidKurus);
    expect(acc.paidKurus).toBe(before.paidKurus);
    expect(acc.generalPaidKurus).toBe(before.generalPaidKurus);
    expect(acc.plans[0].paymentPlan.installments.map((i: { paidKurus: number }) => i.paidKurus)).toEqual(before.plans[0].paymentPlan.installments.map((i: { paidKurus: number }) => i.paidKurus));
  });
});
