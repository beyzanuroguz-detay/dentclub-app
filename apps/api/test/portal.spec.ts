import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, desc, eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { clinicToday } from '../src/common/clinic-time';
import { Database, DB } from '../src/db/db.module';
import { anamnesisRecords, appointmentRequests, appointments, consentTemplates, notifications, patientConsents, patientOtps, patients, planItems, planOptions, priceItems, treatmentPlans, users } from '../src/db/schema';
import { otpHash } from '../src/portal/portal.service';
import { EMPTY_ANAMNESIS } from '@dentclub/shared';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const H = 3_600_000;
const phone = `55${String(stamp).slice(-8)}`;
const sig = 'data:image/png;base64,iVBORw0KGgo=';

describe('hasta portalı ve online randevu (DENT-20)', () => {
  let app: INestApplication;
  let db: Database;
  let tAsistan: string, tHasta: string, hekimId: string, asistanId: string, pid: string, sibling: string, apptId: string, tplIslem: string;
  const api = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const code = async (c: string) => db.insert(patientOtps).values({ phone, codeHash: otpHash(phone, c), expiresAt: new Date(Date.now() + 300_000) });

  beforeAll(async () => {
    process.env.MESSAGE_DRIVER = 'kayit';
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    const h = await hashPassword(pw);
    [hekimId, asistanId] = (await db.insert(users).values([
      { fullName: 'Dt. Portal', email: `hp-${stamp}@test.local`, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan Portal', email: `ap-${stamp}@test.local`, passwordHash: h, role: 'ASISTAN' },
    ]).returning()).map((u) => u.id);
    tAsistan = (await api().post('/api/auth/login').send({ email: `ap-${stamp}@test.local`, password: pw })).body.token;
    [pid, sibling] = (await db.insert(patients).values([
      { firstName: 'Portal', lastName: `Hasta${stamp}`, phone, source: 'WEB', birthDate: '1990-01-01' },
      { firstName: 'Çocuk', lastName: `Hasta${stamp}`, phone: '5000000000', guardianPhone: phone, source: 'WEB', birthDate: '2018-01-01' },
    ]).returning()).map((p) => p.id);
    const s = new Date(Date.now() + 48 * H);
    [{ id: apptId }] = await db.insert(appointments).values({ patientId: pid, doctorId: hekimId, startsAt: s, endsAt: new Date(s.getTime() + H / 2) }).returning();
    const [pi] = await db.insert(priceItems).values({ name: `Kanal ${stamp}`, category: 'Endo', priceKurus: 500000 }).returning();
    await db.insert(consentTemplates).values({ kind: 'GENEL', title: `Genel ${stamp}`, body: 'Genel metin' }).returning();
    [{ id: tplIslem }] = await db.insert(consentTemplates).values({ kind: 'ISLEM', title: `Kanal onamı ${stamp}`, body: 'Kanal metni', aftercare: '2 saat yemek yemeyin.', priceItemIds: [pi.id] }).returning();
    const planId = crypto.randomUUID();
    await db.insert(treatmentPlans).values({ id: planId, rootId: planId, patientId: pid, doctorId: hekimId, title: 'Kanal planı', status: 'ONAYLANDI' });
    const [o] = await db.insert(planOptions).values({ planId, label: 'A', title: 'Kanal' }).returning();
    await db.update(treatmentPlans).set({ chosenOptionId: o.id }).where(eq(treatmentPlans.id, planId));
    await db.insert(planItems).values({ optionId: o.id, tooth: 36, priceItemId: pi.id, name: 'Kanal tedavisi', unitKurus: 500000 });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('HP-01: kod ister; kayıtsız numaraya da aynı yanıt; tekrar isteği sınırlanır', async () => {
    expect((await api().post('/api/portal/auth/code').send({ phone })).body).toEqual({ sent: true });
    expect((await api().post('/api/portal/auth/code').send({ phone })).status).toBe(429);
    expect((await api().post('/api/portal/auth/code').send({ phone: '5999999999' })).body).toEqual({ sent: true });
    const rows = await db.select().from(patientOtps).where(eq(patientOtps.phone, phone));
    expect(rows).toHaveLength(1);
    expect(rows[0].codeHash).toHaveLength(64);
  });

  it('HP-01: hatalı kod reddedilir; aynı numarada iki hasta varsa seçim istenir; token personel uçlarında geçmez', async () => {
    await code('123456');
    expect((await api().post('/api/portal/auth/verify').send({ phone, code: '000000' })).status).toBe(400);
    const r1 = await api().post('/api/portal/auth/verify').send({ phone, code: '123456' });
    expect(r1.body.choices.map((c: { id: string }) => c.id).sort()).toEqual([pid, sibling].sort());
    const r2 = await api().post('/api/portal/auth/verify').send({ phone, code: '123456', patientId: pid });
    tHasta = r2.body.token;
    expect(tHasta).toBeTruthy();
    expect((await api().post('/api/portal/auth/verify').send({ phone, code: '123456', patientId: pid })).status).toBe(400);
    expect((await api().get('/api/patients').set(as(tHasta))).status).toBe(401);
    expect((await api().get('/api/portal/me').set(as(tAsistan))).status).toBe(401);
  });

  it('HP-02: randevularım ve onay / erteleme', async () => {
    const me = (await api().get('/api/portal/me').set(as(tHasta))).body;
    expect(me.patient.id).toBe(pid);
    expect(me.appointments[0]).toMatchObject({ id: apptId, canAnswer: true, doctor: 'Dt. Portal' });
    expect(me.todo).toEqual({ anamnesis: true, consents: 2 });
    const ok = await api().post(`/api/portal/appointments/${apptId}/reply`).set(as(tHasta)).send({ reply: 'ONAY' });
    expect(ok.body.appointments[0].status).toBe('ONAYLANDI');
    await api().post(`/api/portal/appointments/${apptId}/reply`).set(as(tHasta)).send({ reply: 'ERTELE' }).expect(200);
    const [a] = await db.select().from(appointments).where(eq(appointments.id, apptId));
    expect(a.status).toBe('IPTAL');
    const n = await db.select().from(notifications).where(and(eq(notifications.userId, hekimId), eq(notifications.kind, 'RANDEVU_ERTELEME')));
    expect(n).toHaveLength(1);
    expect((await api().post(`/api/portal/appointments/${apptId}/reply`).set(as(tHasta)).send({ reply: 'ONAY' })).status).toBe(409);
  });

  it('HP-03: online randevu talebi (portal ve web sitesi); personel kapatır', async () => {
    const d = clinicToday();
    const r = await api().post('/api/portal/requests').set(as(tHasta)).send({ preferredDate: d, part: 'SABAH', note: 'Ağrı var' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ patientId: pid, status: 'BEKLIYOR', name: `Portal Hasta${stamp}` });
    expect((await api().post('/api/public/appointment-requests').send({ preferredDate: d, part: 'AKSAM' })).status).toBe(400);
    expect((await api().post('/api/public/appointment-requests').send({ firstName: 'Web', lastName: 'Ziyaretçi', phone: '0532 111 22 33', preferredDate: '2000-01-01', part: 'AKSAM' })).status).toBe(400);
    const w = await api().post('/api/public/appointment-requests').send({ firstName: 'Web', lastName: `Ziyaretçi${stamp}`, phone: '0532 111 22 33', preferredDate: d, part: 'AKSAM' });
    expect(w.body).toMatchObject({ patientId: null, phone: '5321112233' });
    expect((await db.select().from(notifications).where(and(eq(notifications.userId, asistanId), eq(notifications.kind, 'RANDEVU_TALEBI'))))).toHaveLength(2);
    const list = (await api().get('/api/appointment-requests?status=BEKLIYOR').set(as(tAsistan))).body;
    expect(list.some((x: { id: string }) => x.id === w.body.id)).toBe(true);
    const c = await api().post(`/api/appointment-requests/${w.body.id}/close`).set(as(tAsistan)).send({ status: 'RED' });
    expect(c.body.status).toBe('RED');
    expect((await api().post(`/api/appointment-requests/${w.body.id}/close`).set(as(tAsistan)).send({ status: 'RED' })).status).toBe(409);
    expect((await api().get('/api/appointment-requests').set(as(tHasta))).status).toBe(401);
    await db.delete(appointmentRequests).where(eq(appointmentRequests.phone, '5321112233'));
  });

  it('HP-04: tedavi planı fiyatsız gelir', async () => {
    const plans = (await api().get('/api/portal/plans').set(as(tHasta))).body;
    expect(plans).toHaveLength(1);
    expect(plans[0].options[0].items[0]).toEqual({ tooth: 36, name: 'Kanal tedavisi', qty: 1, stage: 1, sessions: 1, note: null });
    expect(JSON.stringify(plans)).not.toMatch(/Kurus|500000/);
  });

  it('HP-05: anamnez formu yeni sürüm açar', async () => {
    const r = await api().put('/api/portal/anamnesis').set(as(tHasta)).send({ ...EMPTY_ANAMNESIS, allergies: ['PENISILIN'] });
    expect(r.status).toBe(200);
    expect(r.body.due).toBe(false);
    const [row] = await db.select().from(anamnesisRecords).where(eq(anamnesisRecords.patientId, pid)).orderBy(desc(anamnesisRecords.version));
    expect(row.createdById).toBeNull();
    expect(row.critical.length).toBeGreaterThan(0);
  });

  it('HP-06/07: bekleyen onamı imzalar; bekleyen olmayan reddedilir; bilgilendirme görünür', async () => {
    const c = (await api().get('/api/portal/consents').set(as(tHasta))).body;
    // Başka testlerin GENEL şablonu da olabilir: en eski etkin GENEL şablon istenir.
    expect(c.pending.map((p: { kind: string }) => p.kind).sort()).toEqual(['GENEL', 'ISLEM']);
    expect(c.pending.find((p: { kind: string }) => p.kind === 'ISLEM')).toMatchObject({ templateId: tplIslem, items: [{ tooth: 36, name: 'Kanal tedavisi' }] });
    const body = { templateId: tplIslem, planItemIds: [], signerName: 'Portal Hasta', signerRelation: 'HASTA', signature: sig };
    const s = await api().post('/api/portal/consents').set(as(tHasta)).send(body);
    expect(s.status).toBe(201);
    expect(s.body.pending.map((p: { kind: string }) => p.kind)).toEqual(['GENEL']);
    expect(s.body.signed).toHaveLength(1);
    expect((await api().post('/api/portal/consents').set(as(tHasta)).send(body)).status).toBe(403);
    const [pc] = await db.select().from(patientConsents).where(eq(patientConsents.patientId, pid));
    expect(pc).toMatchObject({ takenById: null, signedVia: 'PORTAL' });
    const staffView = (await api().get(`/api/patients/${pid}/consents`).set(as(tAsistan))).body;
    expect(staffView[0].takenBy).toBe('Hasta (online)');
    const ac = (await api().get('/api/portal/aftercare').set(as(tHasta))).body;
    expect(ac[0]).toMatchObject({ text: '2 saat yemek yemeyin.', teeth: [36] });
  });
});
