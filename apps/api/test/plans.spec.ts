import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { accessLogs, patients, priceItems, treatmentPlans, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const yon = { email: `yon-p-${stamp}@test.local`, password: pw };
const hekim = { email: `hekim-p-${stamp}@test.local`, password: pw };
const asistan = { email: `asistan-p-${stamp}@test.local`, password: pw };

describe('tedavi planı ve teklif (DENT-9)', () => {
  let app: INestApplication;
  let db: Database;
  let tY: string, tH: string, tA: string;
  let pid: string;
  let implant: string, kron: string, dolgu: string;
  let planId: string;
  const userIds: string[] = [];
  const api = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  const body = (over: Record<string, unknown> = {}) => ({
    title: '36 eksik diş',
    options: [
      { label: 'A', title: 'İmplant', items: [{ tooth: 36, priceItemId: implant, stage: 1, sessions: 2 }, { tooth: 36, priceItemId: kron, stage: 2 }] },
      { label: 'B', title: 'Dolgu', items: [{ tooth: 36, priceItemId: dolgu }] },
    ],
    ...over,
  });

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    await seed(db);
    const h = await hashPassword(pw);
    const u = await db
      .insert(users)
      .values([
        { fullName: 'Dt. Yönetici P', email: yon.email, passwordHash: h, role: 'YONETICI' },
        { fullName: 'Dt. Plan', email: hekim.email, passwordHash: h, role: 'HEKIM' },
        { fullName: 'Asistan P', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
      ])
      .returning();
    userIds.push(...u.map((x) => x.id));
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Plan', lastName: `Hasta${stamp}`, phone: '5330004455', source: 'KAPIDAN' }).returning();
    const p = await db
      .insert(priceItems)
      .values([
        { name: `İmplant ${stamp}`, category: 'İmplant', priceKurus: 2_000_000, perTooth: true },
        { name: `Kron ${stamp}`, category: 'Protez', priceKurus: 800_000, perTooth: true },
        { name: `Dolgu ${stamp}`, category: 'Restoratif', priceKurus: 200_000, perTooth: true },
      ])
      .returning();
    [implant, kron, dolgu] = p.map((x) => x.id);
    tY = (await api().post('/api/auth/login').send(yon)).body.token;
    tH = (await api().post('/api/auth/login').send(hekim)).body.token;
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
  });

  afterAll(async () => {
    await db.delete(treatmentPlans).where(eq(treatmentPlans.patientId, pid));
    await db.delete(accessLogs).where(eq(accessLogs.patientId, pid));
    await db.delete(patients).where(like(patients.lastName, `%${stamp}%`));
    await db.delete(priceItems).where(like(priceItems.name, `%${stamp}%`));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('fiyat listesini herkes görür, yalnız yönetici hekim düzenler', async () => {
    const l = await api().get('/api/price-items').set(as(tA)).expect(200);
    expect(l.body.some((x: { id: string }) => x.id === implant)).toBe(true);
    await api().post('/api/price-items').set(as(tH)).send({ name: `Yeni ${stamp}`, category: 'Genel', priceKurus: 1000, perTooth: false }).expect(403);
    const r = await api().post('/api/price-items').set(as(tY)).send({ name: `Yeni ${stamp}`, category: 'Genel', priceKurus: 1000, perTooth: false }).expect(201);
    await api().post('/api/price-items').set(as(tY)).send({ name: `yeni ${stamp}`, category: 'Genel', priceKurus: 1, perTooth: false }).expect(409);
    await api().put(`/api/price-items/${r.body.id}`).set(as(tY)).send({ name: `Yeni ${stamp}`, category: 'Genel', priceKurus: 1000, perTooth: false, active: false }).expect(200);
    const act = await api().get('/api/price-items').set(as(tY)).expect(200);
    expect(act.body.some((x: { id: string }) => x.id === r.body.id)).toBe(false);
    const all = await api().get('/api/price-items?all=1').set(as(tY)).expect(200);
    expect(all.body.some((x: { id: string }) => x.id === r.body.id)).toBe(true);
  });

  it('hekim plan yazar, fiyat listeden kopyalanır; asistan yazamaz', async () => {
    await api().post(`/api/patients/${pid}/plans`).set(as(tA)).send(body()).expect(403);
    const r = await api().post(`/api/patients/${pid}/plans`).set(as(tH)).send(body()).expect(201);
    planId = r.body.id;
    expect(r.body.status).toBe('TASLAK');
    expect(r.body.version).toBe(1);
    expect(r.body.options[0].totalKurus).toBe(2_800_000);
    expect(r.body.options[1].totalKurus).toBe(200_000);
    expect(r.body.doctor.name).toBe('Dt. Plan');
  });

  it('dişe bağlı işlemde diş zorunlu', async () => {
    const b = body({ options: [{ label: 'A', title: 'X', items: [{ priceItemId: dolgu }] }] });
    await api().post(`/api/patients/${pid}/plans`).set(as(tH)).send(b).expect(400);
  });

  it('indirim ve kalem fiyatı yalnız yönetici hekimde', async () => {
    await api().put(`/api/plans/${planId}`).set(as(tH)).send(body({ discountType: 'YUZDE', discountValue: 10 })).expect(403);
    const b = body();
    (b.options as { items: { unitKurus?: number }[] }[])[1].items[0].unitKurus = 150_000;
    await api().put(`/api/plans/${planId}`).set(as(tH)).send(b).expect(403);
    const r = await api().put(`/api/plans/${planId}`).set(as(tY)).send(body({ discountType: 'YUZDE', discountValue: 10, discountNote: 'Aile' })).expect(200);
    expect(r.body.id).toBe(planId);
    expect(r.body.options[0].discountKurus).toBe(280_000);
    expect(r.body.options[0].totalKurus).toBe(2_520_000);
    // hekim indirimi değiştirmeden düzenleyebilir
    await api().put(`/api/plans/${planId}`).set(as(tH)).send(body({ title: '36 eksik', discountType: 'YUZDE', discountValue: 10, discountNote: 'Aile' })).expect(200);
  });

  it('teklif → onay (seçenek seçilir); onaylı plan düzenlenince yeni sürüm', async () => {
    await api().post(`/api/plans/${planId}/offer`).set(as(tH)).expect(201);
    const v = (await api().get(`/api/plans/${planId}`).set(as(tA)).expect(200)).body;
    expect(v.status).toBe('TEKLIF');
    const a = await api().post(`/api/plans/${planId}/approve`).set(as(tH)).send({ optionId: v.options[0].id }).expect(201);
    expect(a.body.status).toBe('ONAYLANDI');
    expect(a.body.chosenOptionId).toBe(v.options[0].id);
    await api().post(`/api/plans/${planId}/reject`).set(as(tH)).send({ reason: 'FIYAT' }).expect(409);

    // liste fiyatı sonradan değişse de plandaki fiyat korunur
    await db.update(priceItems).set({ priceKurus: 9_999_900 }).where(eq(priceItems.id, implant));
    const n = await api().put(`/api/plans/${planId}`).set(as(tH)).send(body({ title: '36 revize', discountType: 'YUZDE', discountValue: 10, discountNote: 'Aile' })).expect(200);
    expect(n.body.id).not.toBe(planId);
    expect(n.body.version).toBe(2);
    expect(n.body.status).toBe('TEKLIF');
    expect(n.body.options[0].subtotalKurus).toBe(2_800_000);
    expect(n.body.versions.map((x: { status: string }) => x.status)).toEqual(['TEKLIF', 'REVIZE']);
    await api().put(`/api/plans/${planId}`).set(as(tH)).send(body()).expect(409);
    planId = n.body.id;

    const list = (await api().get(`/api/patients/${pid}/plans`).set(as(tA)).expect(200)).body;
    expect(list).toHaveLength(2);
    const all = (await api().get('/api/plans').set(as(tA)).expect(200)).body;
    expect(all.some((x: { status: string; patient: { id: string } }) => x.patient.id === pid && x.status === 'REVIZE')).toBe(false);
  });

  it('ret nedeni zorunlu; fiyat nedeniyle ret kampanya listesine düşer', async () => {
    await api().post(`/api/plans/${planId}/reject`).set(as(tH)).send({}).expect(400);
    const r = await api().post(`/api/plans/${planId}/reject`).set(as(tH)).send({ reason: 'FIYAT', note: 'Düşünecek' }).expect(201);
    expect(r.body.status).toBe('REDDEDILDI');
    const c = (await api().get('/api/plans/campaign').set(as(tA)).expect(200)).body;
    expect(c.some((x: { id: string }) => x.id === planId)).toBe(true);
    const logs = await db.select().from(accessLogs).where(eq(accessLogs.patientId, pid));
    expect(logs.some((l) => l.action === 'plan:ret')).toBe(true);
  });
});
