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
import { accessLogs, consentItems, consentTemplates, patientConsents, patients, priceItems, treatmentPlans, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const yon = { email: `yon-o-${stamp}@test.local`, password: pw };
const asistan = { email: `asistan-o-${stamp}@test.local`, password: pw };
const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('dijital onam (DENT-10)', () => {
  let app: INestApplication;
  let db: Database;
  let tY: string, tA: string;
  let pid: string, child: string;
  let kanal: string, dolgu: string;
  let genel: string, kanalTpl: string;
  let itemKanal: string;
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
      { fullName: 'Dt. Onam', email: yon.email, passwordHash: h, role: 'YONETICI' },
      { fullName: 'Asistan O', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    userIds.push(...u.map((x) => x.id));
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Onam', lastName: `Hasta${stamp}`, phone: '5330006677', source: 'KAPIDAN', birthDate: '1980-01-01' }).returning();
    [{ id: child }] = await db.insert(patients).values({ firstName: 'Çocuk', lastName: `Hasta${stamp}`, phone: '5330006678', source: 'KAPIDAN', birthDate: '2018-05-05', guardianName: 'Anne' }).returning();
    [{ id: kanal }, { id: dolgu }] = await db.insert(priceItems).values([
      { name: `Kanal ${stamp}`, category: 'Endodonti', priceKurus: 600_000, perTooth: true },
      { name: `Dolgu ${stamp}`, category: 'Restoratif', priceKurus: 200_000, perTooth: true },
    ]).returning();
    tY = (await api().post('/api/auth/login').send(yon)).body.token;
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
  });

  afterAll(async () => {
    const cs = await db.select({ id: patientConsents.id }).from(patientConsents).where(inArray(patientConsents.patientId, [pid, child]));
    if (cs.length) await db.delete(consentItems).where(inArray(consentItems.consentId, cs.map((c) => c.id)));
    await db.delete(patientConsents).where(inArray(patientConsents.patientId, [pid, child]));
    await db.delete(consentTemplates).where(like(consentTemplates.title, `%${stamp}%`));
    await db.delete(treatmentPlans).where(inArray(treatmentPlans.patientId, [pid, child]));
    await db.delete(accessLogs).where(inArray(accessLogs.patientId, [pid, child]));
    await db.delete(patients).where(like(patients.lastName, `%${stamp}%`));
    await db.delete(priceItems).where(like(priceItems.name, `%${stamp}%`));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('şablonu yalnız yönetici düzenler; metin değişince sürüm artar', async () => {
    const t = { kind: 'ISLEM', title: `Kanal onamı ${stamp}`, body: 'Kanal tedavisinin riskleri anlatıldı, onaylıyorum.', aftercare: 'Sert yemeyin.', priceItemIds: [kanal], active: true };
    await api().post('/api/consent-templates').set(as(tA)).send(t).expect(403);
    const r = await api().post('/api/consent-templates').set(as(tY)).send(t).expect(201);
    kanalTpl = r.body.id;
    expect(r.body.version).toBe(1);
    const g = await api().post('/api/consent-templates').set(as(tY)).send({ ...t, kind: 'GENEL', title: `Genel ${stamp}`, priceItemIds: [] }).expect(201);
    genel = g.body.id;
    const same = await api().put(`/api/consent-templates/${kanalTpl}`).set(as(tY)).send({ ...t, active: true }).expect(200);
    expect(same.body.version).toBe(1);
    const v2 = await api().put(`/api/consent-templates/${kanalTpl}`).set(as(tY)).send({ ...t, body: t.body + ' Kron önerilebilir.' }).expect(200);
    expect(v2.body.version).toBe(2);
  });

  it('onaylı plandaki kalem için onam eksik görünür; asistan imzalatır, kopya saklanır', async () => {
    const plan = (await api().post(`/api/patients/${pid}/plans`).set(as(tY)).send({ title: 'Plan', options: [{ label: 'A', title: 'Seçenek', items: [{ tooth: 36, priceItemId: kanal }, { tooth: 37, priceItemId: dolgu }] }] }).expect(201)).body;
    await api().post(`/api/plans/${plan.id}/approve`).set(as(tY)).send({ optionId: plan.options[0].id }).expect(201);
    itemKanal = plan.options[0].items.find((i: { tooth: number }) => i.tooth === 36).id;

    let st = (await api().get(`/api/patients/${pid}/consent-status`).set(as(tA)).expect(200)).body;
    expect(st.general).toBe(false);
    expect(st.missing).toHaveLength(1);
    expect(st.missing[0]).toMatchObject({ tooth: 36, templateId: kanalTpl });

    await api().post(`/api/patients/${pid}/consents`).set(as(tA)).send({ templateId: kanalTpl, planItemIds: [], signerName: 'Onam Hasta', signerRelation: 'HASTA', signature: SIG }).expect(400);
    await api().post(`/api/patients/${pid}/consents`).set(as(tA)).send({ templateId: kanalTpl, planItemIds: [itemKanal], signerName: 'Onam Hasta', signerRelation: 'HASTA', signature: 'x' }).expect(400);
    const c = await api().post(`/api/patients/${pid}/consents`).set(as(tA)).send({ templateId: kanalTpl, planItemIds: [itemKanal], signerName: 'Onam Hasta', signerRelation: 'HASTA', signature: SIG }).expect(201);
    expect(c.body).toMatchObject({ templateVersion: 2, takenBy: 'Asistan O', items: [{ tooth: 36 }] });
    await api().post(`/api/patients/${pid}/consents`).set(as(tA)).send({ templateId: genel, planItemIds: [], signerName: 'Onam Hasta', signerRelation: 'HASTA', signature: SIG }).expect(201);

    st = (await api().get(`/api/patients/${pid}/consent-status`).set(as(tA)).expect(200)).body;
    expect(st).toEqual({ general: true, missing: [] });

    // şablon değişse de imzalı metin değişmez
    await api().put(`/api/consent-templates/${kanalTpl}`).set(as(tY)).send({ kind: 'ISLEM', title: `Kanal onamı ${stamp}`, body: 'Tamamen yeni metin, en az yirmi karakter.', priceItemIds: [kanal], active: true }).expect(200);
    const list = (await api().get(`/api/patients/${pid}/consents`).set(as(tA)).expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === c.body.id).body).toContain('Kron önerilebilir');
    const sig = await api().get(`/api/consents/${c.body.id}/signature`).set(as(tA)).expect(200);
    expect(sig.body.signature).toBe(SIG);
  });

  it('plan revize edilse de aynı işlem + diş onamlı sayılır', async () => {
    const [p] = await db.select({ id: treatmentPlans.id }).from(treatmentPlans).where(eq(treatmentPlans.patientId, pid));
    await api().put(`/api/plans/${p.id}`).set(as(tY)).send({ title: 'Plan v2', options: [{ label: 'A', title: 'Seçenek', items: [{ tooth: 36, priceItemId: kanal }, { tooth: 46, priceItemId: kanal }] }] }).expect(200);
    const v2 = (await api().get(`/api/patients/${pid}/plans`).set(as(tA))).body.find((x: { status: string }) => x.status === 'TEKLIF');
    const full = (await api().get(`/api/plans/${v2.id}`).set(as(tY))).body;
    await api().post(`/api/plans/${v2.id}/approve`).set(as(tY)).send({ optionId: full.options[0].id }).expect(201);
    const st = (await api().get(`/api/patients/${pid}/consent-status`).set(as(tA))).body;
    expect(st.missing.map((m: { tooth: number }) => m.tooth)).toEqual([46]);
  });

  it('18 yaş altı hastada onamı veli imzalar; başka hastanın kalemi bağlanamaz', async () => {
    await api().post(`/api/patients/${child}/consents`).set(as(tA)).send({ templateId: genel, planItemIds: [], signerName: 'Çocuk Hasta', signerRelation: 'HASTA', signature: SIG }).expect(400);
    await api().post(`/api/patients/${child}/consents`).set(as(tA)).send({ templateId: kanalTpl, planItemIds: [itemKanal], signerName: 'Anne', signerRelation: 'VELI', signature: SIG }).expect(400);
    await api().post(`/api/patients/${child}/consents`).set(as(tA)).send({ templateId: genel, planItemIds: [], signerName: 'Anne', signerRelation: 'VELI', signature: SIG }).expect(201);
  });
});
