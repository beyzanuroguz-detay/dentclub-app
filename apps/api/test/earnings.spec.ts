import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { cashClosings, earningLocks, laboratories, labOrders, patients, payments, treatmentPlans, users } from '../src/db/schema';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const MONTH = '2025-03';

describe('kasa ve hakediş (DENT-22)', () => {
  let app: INestApplication;
  let db: Database;
  const t: Record<string, string> = {};
  const ids: string[] = [];
  let pid: string, labId: string;
  const api = () => request(app.getHttpServer());
  const as = (k: string) => ({ Authorization: `Bearer ${t[k]}` });

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    const h = await hashPassword(pw);
    const roles = { y: 'YONETICI', h: 'HEKIM', g: 'GECE_HEKIMI', a: 'ASISTAN' } as const;
    for (const [k, role] of Object.entries(roles)) {
      const [u] = await db.insert(users).values({ fullName: `Hk ${k} ${stamp}`, email: `hk${k}-${stamp}@test.local`, passwordHash: h, role }).returning();
      ids.push(u.id);
      t[k] = (await api().post('/api/auth/login').send({ email: `hk${k}-${stamp}@test.local`, password: pw })).body.token;
    }
    const [, hekim, gece] = ids;
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Hakediş', lastName: `H${stamp}`, phone: '5330007768', source: 'KAPIDAN' }).returning();
    const plan = (doctorId: string) => { const id = crypto.randomUUID(); return { id, rootId: id, patientId: pid, doctorId, title: 'P', status: 'ONAYLANDI' as const }; };
    const [p1, p2] = [plan(hekim), plan(gece)];
    await db.insert(treatmentPlans).values([p1, p2]);
    await db.insert(payments).values([
      { patientId: pid, planId: p1.id, amountKurus: 1_000_000, method: 'NAKIT', paidAt: `${MONTH}-10`, createdById: ids[3] },
      { patientId: pid, planId: p1.id, amountKurus: 100_000, method: 'NAKIT', refund: true, paidAt: `${MONTH}-11`, createdById: ids[3] },
      { patientId: pid, planId: p2.id, amountKurus: 500_000, method: 'KART', paidAt: `${MONTH}-12`, createdById: ids[3] },
      { patientId: pid, amountKurus: 50_000, method: 'HAVALE', paidAt: `${MONTH}-12`, createdById: ids[3] },
    ]);
    [{ id: labId }] = await db.insert(laboratories).values({ name: `Lab ${stamp}` }).returning();
    await db.insert(labOrders).values({ patientId: pid, doctorId: hekim, labId, workType: 'Kron', dueDate: `${MONTH}-20`, deliveredAt: `${MONTH}-20`, costKurus: 400_000, createdById: ids[3] });
  });

  afterAll(async () => {
    await db.delete(earningLocks).where(eq(earningLocks.month, MONTH));
    await db.delete(cashClosings).where(inArray(cashClosings.closedById, ids));
    await db.delete(labOrders).where(eq(labOrders.patientId, pid));
    await db.delete(laboratories).where(eq(laboratories.id, labId));
    await db.delete(payments).where(eq(payments.patientId, pid));
    await db.delete(treatmentPlans).where(eq(treatmentPlans.patientId, pid));
    await app.close();
  });

  it('hakediş: net kârdan pay, gece primi; hekim yalnız kendini görür, asistan göremez', async () => {
    const y = (await api().get(`/api/earnings?month=${MONTH}`).set(as('y'))).body;
    const h = y.rows.find((r: { doctor: { id: string } }) => r.doctor.id === ids[1]);
    expect(h).toMatchObject({ collectedKurus: 1_000_000, refundKurus: 100_000, labKurus: 400_000, netKurus: 500_000, doctorKurus: 200_000, companyKurus: 100_000 });
    const g = y.rows.find((r: { doctor: { id: string } }) => r.doctor.id === ids[2]);
    expect(g).toMatchObject({ doctorKurus: 200_000, bonusKurus: 50_000 });
    expect(y.unassignedKurus).toBeGreaterThanOrEqual(50_000);
    const own = (await api().get(`/api/earnings?month=${MONTH}`).set(as('h'))).body;
    expect(own.rows.map((r: { doctor: { id: string } }) => r.doctor.id)).toEqual([ids[1]]);
    expect(own.unassignedKurus).toBeNull();
    expect((await api().get(`/api/earnings?month=${MONTH}`).set(as('a'))).status).toBe(403);
  });

  it('ay kilidi: yalnız yönetici; kilitli aya ödeme girilmez', async () => {
    expect((await api().post(`/api/earnings/${MONTH}/lock`).set(as('h'))).status).toBe(403);
    const l = await api().post(`/api/earnings/${MONTH}/lock`).set(as('y'));
    expect(l.status).toBe(201);
    expect(l.body.locked).not.toBeNull();
    expect((await api().post(`/api/earnings/${MONTH}/lock`).set(as('y'))).status).toBe(409);
    expect((await api().post(`/api/patients/${pid}/payments`).set(as('a')).send({ amountKurus: 100, method: 'NAKIT', paidAt: `${MONTH}-15` })).status).toBe(409);
  });

  it('gün sonu kasa: beklenen nakit, fark; kapalı güne ödeme girilmez', async () => {
    const day = '2025-04-02';
    await db.insert(payments).values({ patientId: pid, amountKurus: 30_000, method: 'NAKIT', paidAt: day, createdById: ids[3] });
    expect((await api().post('/api/cash/close').set(as('h')).send({ day, countedKurus: 0 })).status).toBe(403);
    const c = await api().post('/api/cash/close').set(as('a')).send({ day, countedKurus: 25_000, note: 'Eksik' });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ expectedCashKurus: 30_000, diffKurus: -5_000 });
    expect((await api().post('/api/cash/close').set(as('a')).send({ day, countedKurus: 1 })).status).toBe(409);
    expect((await api().get(`/api/payments/overview?day=${day}`).set(as('a'))).body.closing.countedKurus).toBe(25_000);
    expect((await api().post(`/api/patients/${pid}/payments`).set(as('a')).send({ amountKurus: 100, method: 'NAKIT', paidAt: day })).status).toBe(409);
  });
});
