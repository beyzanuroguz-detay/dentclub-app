import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { clinicToday } from '../src/common/clinic-time';
import { Database, DB } from '../src/db/db.module';
import { appointments, clinicSettings, notifications, outboundMessages, patients, planItems, planOptions, treatmentPlans, users } from '../src/db/schema';
import { RecallService } from '../src/recall/recall.service';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const H = 3_600_000;

describe('hatırlatmalar (DENT-17)', () => {
  let app: INestApplication;
  let db: Database;
  let svc: RecallService;
  let tA: string, hekimId: string;
  let pA: string, pB: string, pK: string, pN: string, pY: string;
  const uids: string[] = [];
  const pids: string[] = [];
  let oldChannels: unknown;
  const api = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const appt = (patientId: string, startsAt: Date, status: 'PLANLANDI' | 'GELDI' = 'PLANLANDI') =>
    db.insert(appointments).values({ patientId, doctorId: hekimId, startsAt, endsAt: new Date(startsAt.getTime() + H / 2), status }).returning().then((r) => r[0].id);

  beforeAll(async () => {
    process.env.MESSAGE_DRIVER = 'kayit';
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    svc = app.get(RecallService);
    const h = await hashPassword(pw);
    const u = await db.insert(users).values([
      { fullName: 'Dt. Hatırlatma', email: `hh-${stamp}@test.local`, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan H', email: `ah-${stamp}@test.local`, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    uids.push(...u.map((x) => x.id));
    hekimId = uids[0];
    const today = clinicToday();
    const ps = await db.insert(patients).values([
      { firstName: 'Ayla', lastName: `Yarın${stamp}`, phone: '5330001001', source: 'KAPIDAN' },
      { firstName: 'Bora', lastName: `Erteler${stamp}`, phone: '5330001002', source: 'KAPIDAN' },
      { firstName: 'Kemal', lastName: `Kontrol${stamp}`, phone: '5330001003', source: 'KAPIDAN', marketingConsent: true, birthDate: `1990-${today.slice(5)}` },
      { firstName: 'Nur', lastName: `İzinsiz${stamp}`, phone: '5330001004', source: 'KAPIDAN' },
      { firstName: 'Yavuz', lastName: `Yarım${stamp}`, phone: '5330001005', source: 'KAPIDAN' },
    ]).returning();
    pids.push(...ps.map((p) => p.id));
    [pA, pB, pK, pN, pY] = pids;
    const now = Date.now();
    await appt(pA, new Date(now + 20 * H));
    await appt(pB, new Date(now + 30 * H));
    await appt(pK, new Date(now - 200 * 24 * H), 'GELDI');
    await appt(pN, new Date(now - 200 * 24 * H), 'GELDI');
    const planId = crypto.randomUUID();
    await db.insert(treatmentPlans).values({ id: planId, rootId: planId, patientId: pY, doctorId: hekimId, title: 'İmplant', status: 'ONAYLANDI', decidedAt: new Date(now - 40 * 24 * H) });
    const [o] = await db.insert(planOptions).values({ planId, label: 'A', title: 'İmplant' }).returning();
    await db.update(treatmentPlans).set({ chosenOptionId: o.id }).where(eq(treatmentPlans.id, planId));
    await db.insert(planItems).values({ optionId: o.id, name: 'İmplant', unitKurus: 100, qty: 1 });
    const [old] = await db.select().from(clinicSettings).where(eq(clinicSettings.key, 'kanallar'));
    oldChannels = old?.value;
    const v = { clinicName: 'Dentclub', sms: { enabled: true, sender: 'DENTCLUB' }, whatsapp: { enabled: false, number: '' }, eposta: { enabled: false, from: '' }, reminderHours: 24 };
    await db.insert(clinicSettings).values({ key: 'kanallar', value: v }).onConflictDoUpdate({ target: clinicSettings.key, set: { value: v } });
    tA = (await api().post('/api/auth/login').send({ email: `ah-${stamp}@test.local`, password: pw })).body.token;
  });

  afterAll(async () => {
    if (oldChannels) await db.update(clinicSettings).set({ value: oldChannels }).where(eq(clinicSettings.key, 'kanallar'));
    else await db.delete(clinicSettings).where(eq(clinicSettings.key, 'kanallar'));
    await db.delete(notifications).where(inArray(notifications.userId, uids));
    await db.delete(outboundMessages).where(inArray(outboundMessages.patientId, pids));
    await db.delete(treatmentPlans).where(inArray(treatmentPlans.patientId, pids));
    await db.delete(appointments).where(inArray(appointments.patientId, pids));
    await app.close();
  });

  const reminderOf = async (pid: string) => (await db.select().from(outboundMessages).where(and(eq(outboundMessages.patientId, pid), eq(outboundMessages.kind, 'RANDEVU_HATIRLATMA'))));

  it('24 saat kala bir kez hatırlatır, bağlantı ekler', async () => {
    await svc.runReminders();
    await svc.runReminders();
    const a = await reminderOf(pA);
    expect(a).toHaveLength(1);
    expect(a[0].status).toBe('GONDERILDI');
    expect(a[0].body).toContain(`/#r/${a[0].token}`);
    expect(await reminderOf(pB)).toHaveLength(0);
  });

  it('hasta bağlantıdan onaylar; ikinci yanıt kabul edilmez', async () => {
    const [m] = await reminderOf(pA);
    const v = await api().get(`/api/public/reminders/${m.token}`).expect(200);
    expect(v.body).toMatchObject({ firstName: 'Ayla', closed: false, reply: null });
    await api().post(`/api/public/reminders/${m.token}`).send({ reply: 'ONAY' }).expect(201);
    const [a] = await db.select().from(appointments).where(eq(appointments.id, m.appointmentId!));
    expect(a.status).toBe('ONAYLANDI');
    await api().post(`/api/public/reminders/${m.token}`).send({ reply: 'ERTELE' }).expect(409);
    await api().get('/api/public/reminders/yok-boyle-bir-baglanti-000').expect(404);
  });

  it('erteleme randevuyu boşaltır, hekime ve asistana bildirir', async () => {
    await appt(pB, new Date(Date.now() + 5 * H));
    await svc.runReminders();
    const [m] = await reminderOf(pB);
    await api().post(`/api/public/reminders/${m.token}`).send({ reply: 'ERTELE' }).expect(201);
    const [a] = await db.select().from(appointments).where(eq(appointments.id, m.appointmentId!));
    expect(a.status).toBe('IPTAL');
    const n = await db.select().from(notifications).where(and(inArray(notifications.userId, uids), eq(notifications.kind, 'RANDEVU_ERTELEME')));
    expect(n).toHaveLength(2);
  });

  it('listeler: kontrol, yarım kalan, doğum günü', async () => {
    const r = await api().get('/api/recall').set(as(tA)).expect(200);
    const ids = (k: string) => (r.body.lists[k] as { patient: { id: string } }[]).map((c) => c.patient.id).filter((x) => pids.includes(x));
    expect(ids('KONTROL_HATIRLATMA').sort()).toEqual([pK, pN].sort());
    expect(ids('YARIM_TEDAVI')).toEqual([pY]);
    expect(ids('DOGUM_GUNU')).toEqual([pK]);
    expect(ids('UZUN_SURE')).toEqual([]);
    expect(r.body.upcoming.some((u: { patient: { id: string }; reply: string }) => u.patient.id === pA && u.reply === 'ONAY')).toBe(true);
  });

  it('İYS izni olmayana ticari ileti gitmez; 30 gün içinde tekrar gitmez', async () => {
    const r = await api().post('/api/recall/send').set(as(tA)).send({ kind: 'KONTROL_HATIRLATMA', patientIds: [pK, pN] }).expect(201);
    expect(r.body.sent).toBe(1);
    expect(r.body.skipped[0].reason).toContain('İYS');
    const again = await api().post('/api/recall/send').set(as(tA)).send({ kind: 'KONTROL_HATIRLATMA', patientIds: [pK] }).expect(201);
    expect(again.body.skipped[0].reason).toContain('30');
    const y = await api().post('/api/recall/send').set(as(tA)).send({ kind: 'YARIM_TEDAVI', patientIds: [pY] }).expect(201);
    expect(y.body.sent).toBe(1);
  });

  it('günlük iş: doğum günü yılda bir, kontrol son gelişten sonra bir kez', async () => {
    const noon = new Date(`${clinicToday()}T12:00:00+03:00`);
    const early = await svc.runDaily(new Date(`${clinicToday()}T08:00:00+03:00`));
    expect(early).toEqual({ birthday: 0, kontrol: 0 });
    const r1 = await svc.runDaily(noon);
    expect(r1.birthday).toBeGreaterThanOrEqual(1);
    const sent = await db.select().from(outboundMessages).where(and(eq(outboundMessages.patientId, pK), eq(outboundMessages.kind, 'DOGUM_GUNU')));
    expect(sent).toHaveLength(1);
    expect(sent[0].body).not.toMatch(/%|indirim/i);
    await svc.runDaily(noon);
    expect(await db.select().from(outboundMessages).where(and(eq(outboundMessages.patientId, pK), eq(outboundMessages.kind, 'KONTROL_HATIRLATMA')))).toHaveLength(1);
  });

  it('reklam yasağına aykırı şablon kaydedilmez', async () => {
    const tY = await (async () => {
      const [y] = await db.insert(users).values({ fullName: 'Yön H', email: `yh-${stamp}@test.local`, passwordHash: await hashPassword(pw), role: 'YONETICI' }).returning();
      uids.push(y.id);
      return (await api().post('/api/auth/login').send({ email: `yh-${stamp}@test.local`, password: pw })).body.token as string;
    })();
    await api().post('/api/message-templates').set(as(tY)).send({ event: 'DOGUM_GUNU', channel: 'SMS', title: `Doğum ${stamp}`, body: 'Doğum gününüze özel %20 indirim {hasta}', active: true }).expect(400);
  });
});
