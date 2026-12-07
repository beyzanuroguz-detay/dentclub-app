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
import { accessLogs, laboratories, labOrderEvents, labOrders, patients, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const hekim = { email: `hekim-l-${stamp}@test.local`, password: pw };
const asistan = { email: `asistan-l-${stamp}@test.local`, password: pw };
const day = (n: number) => new Date(Date.now() + 3 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

describe('laboratuvar iş emri (DENT-15)', () => {
  let app: INestApplication;
  let db: Database;
  let tH: string, tA: string, hekimId: string, pid: string, lab1: string, lab2: string, orderId: string;
  const userIds: string[] = [];
  const api = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    await seed(db);
    const h = await hashPassword(pw);
    const u = await db.insert(users).values([
      { fullName: 'Dt. Lab', email: hekim.email, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan L', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    userIds.push(...u.map((x) => x.id));
    hekimId = u[0].id;
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Lab', lastName: `Hasta${stamp}`, phone: '5330007788', source: 'KAPIDAN' }).returning();
    [{ id: lab1 }, { id: lab2 }] = await db.insert(laboratories).values([{ name: `Lab A ${stamp}` }, { name: `Lab B ${stamp}` }]).returning();
    tH = (await api().post('/api/auth/login').send(hekim)).body.token;
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
  });

  afterAll(async () => {
    await db.delete(labOrders).where(eq(labOrders.patientId, pid));
    await db.delete(laboratories).where(inArray(laboratories.id, [lab1, lab2]));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(patients).where(eq(patients.id, pid));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('hekim iş emri açar; prova teslim + 4–5 gün önerilir', async () => {
    const r = await api().post('/api/lab/orders').set(as(tH)).send({ patientId: pid, doctorId: hekimId, labId: lab1, workType: 'Zirkonyum kron', teeth: '36', shade: 'A2', dueDate: day(7), costKurus: 150000 }).expect(201);
    orderId = r.body.id;
    expect(r.body.status).toBe('HAZIRLANIYOR');
    expect(r.body.fitting).toEqual({ from: day(11), to: day(12) });
    expect(r.body.events).toHaveLength(1);
  });

  it('laboratuvarı yalnız hekim değiştirir', async () => {
    await api().patch(`/api/lab/orders/${orderId}`).set(as(tA)).send({ labId: lab2 }).expect(403);
    const r = await api().patch(`/api/lab/orders/${orderId}`).set(as(tH)).send({ labId: lab2 }).expect(200);
    expect(r.body.lab.id).toBe(lab2);
  });

  it('asistan durumu günceller; geçersiz geçiş reddedilir', async () => {
    await api().post(`/api/lab/orders/${orderId}/status`).set(as(tA)).send({ status: 'TAKILDI' }).expect(409);
    const r = await api().post(`/api/lab/orders/${orderId}/status`).set(as(tA)).send({ status: 'LABDA', note: 'Kuryeyle gitti' }).expect(201);
    expect(r.body.sentAt).toBe(day(0));
    await api().patch(`/api/lab/orders/${orderId}`).set(as(tH)).send({ labId: lab1 }).expect(409);
  });

  it('teslimi geçen iş hekim ve asistana uyarı olarak düşer', async () => {
    await db.update(labOrders).set({ dueDate: day(-2) }).where(eq(labOrders.id, orderId));
    const a = (await api().get('/api/lab/alerts').set(as(tH)).expect(200)).body;
    expect(a.find((o: { id: string }) => o.id === orderId)?.lateDays).toBe(2);
    expect((await api().get('/api/lab/alerts').set(as(tA)).expect(200)).body.some((o: { id: string }) => o.id === orderId)).toBe(true);
    expect((await api().get('/api/lab/orders?view=geciken').set(as(tA)).expect(200)).body.some((o: { id: string }) => o.id === orderId)).toBe(true);
  });

  it('teslim → prova → revizyonda yeni teslim tarihi gerekir → takıldı', async () => {
    const g = await api().post(`/api/lab/orders/${orderId}/status`).set(as(tA)).send({ status: 'GELDI' }).expect(201);
    expect(g.body.deliveredAt).toBe(day(0));
    await api().post(`/api/lab/orders/${orderId}/status`).set(as(tA)).send({ status: 'PROVA' }).expect(201);
    await api().post(`/api/lab/orders/${orderId}/status`).set(as(tA)).send({ status: 'LABDA' }).expect(400);
    await api().post(`/api/lab/orders/${orderId}/status`).set(as(tA)).send({ status: 'LABDA', dueDate: day(3), note: 'Renk düzeltme' }).expect(201);
    await api().post(`/api/lab/orders/${orderId}/status`).set(as(tA)).send({ status: 'GELDI' }).expect(201);
    const t = await api().post(`/api/lab/orders/${orderId}/status`).set(as(tA)).send({ status: 'TAKILDI' }).expect(201);
    expect(t.body.fitting).toBeNull();
    expect(t.body.events.map((e: { status: string }) => e.status)).toEqual(['HAZIRLANIYOR', 'LABDA', 'GELDI', 'PROVA', 'LABDA', 'GELDI', 'TAKILDI']);
    await api().patch(`/api/lab/orders/${orderId}`).set(as(tH)).send({ costKurus: 1 }).expect(409);
    expect((await db.select().from(labOrderEvents).where(eq(labOrderEvents.orderId, orderId))).length).toBe(7);
  });

  it('lab listesini yalnız yönetici düzenler', async () => {
    await api().post('/api/labs').set(as(tH)).send({ name: 'Yeni Lab' }).expect(403);
    expect((await api().get('/api/labs').set(as(tA)).expect(200)).body.some((l: { id: string }) => l.id === lab1)).toBe(true);
  });
});
