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
import { accessLogs, consentItems, consentTemplates, patientConsents, patients, priceItems, sessionItems, treatmentPlans, treatmentSessions, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const hekim = { email: `hekim-s-${stamp}@test.local`, password: pw };
const asistan = { email: `asistan-s-${stamp}@test.local`, password: pw };
const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const today = new Date().toISOString().slice(0, 10);

describe('tedavi seansı (DENT-11)', () => {
  let app: INestApplication;
  let db: Database;
  let tH: string, tA: string, hekimId: string;
  let pid: string, planId: string;
  let implant: string, kron: string, tpl: string, genel: string;
  let itImplant: string, itKron: string;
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
      { fullName: 'Dt. Seans', email: hekim.email, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan S', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    userIds.push(...u.map((x) => x.id));
    hekimId = u[0].id;
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Seans', lastName: `Hasta${stamp}`, phone: '5330008899', source: 'KAPIDAN' }).returning();
    [{ id: implant }, { id: kron }] = await db.insert(priceItems).values([
      { name: `İmplant ${stamp}`, category: 'İmplant', priceKurus: 1, perTooth: true },
      { name: `Kron ${stamp}`, category: 'Protez', priceKurus: 1, perTooth: true },
    ]).returning();
    [{ id: tpl }, { id: genel }] = await db.insert(consentTemplates).values([
      { kind: 'ISLEM', title: `İmplant onamı ${stamp}`, body: 'x'.repeat(30), priceItemIds: [implant] },
      { kind: 'GENEL', title: `Genel onam ${stamp}`, body: 'x'.repeat(30) },
    ]).returning();
    tH = (await api().post('/api/auth/login').send(hekim)).body.token;
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
    const plan = (await api().post(`/api/patients/${pid}/plans`).set(as(tH)).send({ title: 'İmplant', options: [{ label: 'A', title: 'İmplant', items: [{ tooth: 46, priceItemId: implant, stage: 1, sessions: 2 }, { tooth: 46, priceItemId: kron, stage: 2 }] }] }).expect(201)).body;
    planId = plan.id;
    [itImplant, itKron] = plan.options[0].items.map((i: { id: string }) => i.id);
  });

  afterAll(async () => {
    const ss = await db.select({ id: treatmentSessions.id }).from(treatmentSessions).where(eq(treatmentSessions.patientId, pid));
    if (ss.length) await db.delete(sessionItems).where(inArray(sessionItems.sessionId, ss.map((s) => s.id)));
    await db.delete(treatmentSessions).where(eq(treatmentSessions.patientId, pid));
    const cs = await db.select({ id: patientConsents.id }).from(patientConsents).where(eq(patientConsents.patientId, pid));
    if (cs.length) await db.delete(consentItems).where(inArray(consentItems.consentId, cs.map((c) => c.id)));
    await db.delete(patientConsents).where(eq(patientConsents.patientId, pid));
    await db.delete(consentTemplates).where(inArray(consentTemplates.id, [tpl, genel]));
    await db.delete(treatmentPlans).where(eq(treatmentPlans.patientId, pid));
    await db.delete(accessLogs).where(eq(accessLogs.patientId, pid));
    await db.delete(patients).where(like(patients.lastName, `%${stamp}%`));
    await db.delete(priceItems).where(like(priceItems.name, `%${stamp}%`));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  const body = (over: Record<string, unknown> = {}) => ({ doctorId: hekimId, date: today, durationMin: 60, items: [{ planItemId: itImplant, completed: false, material: 'Straumann BLT 4.1x10', lot: 'LOT-AB12' }], ...over });

  it('onaylanmamış plan kalemi işaretlenemez (plan dışı → revize)', async () => {
    await api().post(`/api/patients/${pid}/sessions`).set(as(tA)).send(body()).expect(400);
    const v = (await api().get(`/api/plans/${planId}`).set(as(tH))).body;
    await api().post(`/api/plans/${planId}/approve`).set(as(tH)).send({ optionId: v.options[0].id }).expect(201);
  });

  it('onam eksikse uyarı (409), onaylayınca kaydedilir; asistan girer, onaylayamaz', async () => {
    const r = await api().post(`/api/patients/${pid}/sessions`).set(as(tA)).send(body()).expect(409);
    expect(r.body.message).toContain('Onam eksik');
    await api().post(`/api/patients/${pid}/sessions`).set(as(tA)).send(body({ approve: true, ackMissingConsent: true })).expect(403);
    await api().post(`/api/patients/${pid}/sessions`).set(as(tA)).send(body({ satisfactionNote: 'x', ackMissingConsent: true })).expect(403);
    const s = await api().post(`/api/patients/${pid}/sessions`).set(as(tA)).send(body({ ackMissingConsent: true })).expect(201);
    expect(s.body).toMatchObject({ status: 'BEKLIYOR', enteredBy: 'Asistan S', items: [{ lot: 'LOT-AB12', tooth: 46 }] });
    expect(s.body.satisfactionNote).toBeUndefined();
    // onaylanmadan ilerlemeye sayılmaz
    let pr = (await api().get(`/api/patients/${pid}/progress`).set(as(tA))).body;
    expect(pr.items.find((i: { planItemId: string }) => i.planItemId === itImplant).sessionsDone).toBe(0);
    await api().post(`/api/sessions/${s.body.id}/approve`).set(as(tA)).send({}).expect(403);
    const ok = await api().post(`/api/sessions/${s.body.id}/approve`).set(as(tH)).send({ satisfactionNote: 'Çok memnun' }).expect(201);
    expect(ok.body).toMatchObject({ status: 'ONAYLANDI', approvedBy: 'Dt. Seans', satisfactionNote: 'Çok memnun' });
    pr = (await api().get(`/api/patients/${pid}/progress`).set(as(tA))).body;
    expect(pr.items.find((i: { planItemId: string }) => i.planItemId === itImplant)).toMatchObject({ sessionsDone: 1, completed: false });
    const list = (await api().get(`/api/patients/${pid}/sessions`).set(as(tA))).body;
    expect(list[0].satisfactionNote).toBeUndefined();
  });

  it('onam alındıktan sonra uyarısız; hekim doğrudan onaylar, kalem tamamlanır', async () => {
    for (const [templateId, planItemIds] of [[tpl, [itImplant]], [genel, []]] as const) {
      await api().post(`/api/patients/${pid}/consents`).set(as(tA)).send({ templateId, planItemIds, signerName: 'Seans Hasta', signerRelation: 'HASTA', signature: SIG }).expect(201);
    }
    const s = await api().post(`/api/patients/${pid}/sessions`).set(as(tH)).send(body({ approve: true, items: [{ planItemId: itImplant, completed: true }] })).expect(201);
    expect(s.body.status).toBe('ONAYLANDI');
    const pr = (await api().get(`/api/patients/${pid}/progress`).set(as(tA))).body;
    expect(pr.items.find((i: { planItemId: string }) => i.planItemId === itImplant)).toMatchObject({ sessionsDone: 2, completed: true });
    expect(pr.items.find((i: { planItemId: string }) => i.planItemId === itKron)).toMatchObject({ sessionsDone: 0, completed: false, stage: 2 });
    expect(pr.delay).toBeNull();
  });

  it('sıradaki aşama 30 günü geçip randevu yoksa gecikme uyarısı', async () => {
    await db.update(treatmentSessions).set({ date: '2020-01-01' }).where(eq(treatmentSessions.patientId, pid));
    const pr = (await api().get(`/api/patients/${pid}/progress`).set(as(tA))).body;
    expect(pr.delay).toMatchObject({ planId, stage: 2 });
    const all = (await api().get('/api/sessions/delayed').set(as(tA)).expect(200)).body;
    expect(all.find((d: { planId: string }) => d.planId === planId)).toMatchObject({ nextItems: [`46 Kron ${stamp}`] });
  });
});
