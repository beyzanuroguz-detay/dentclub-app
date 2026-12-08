import 'reflect-metadata';
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { adIssues, namesDoctor, renderMessage } from '@dentclub/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { clinicToday, toClinicLocal } from '../src/common/clinic-time';
import { Database, DB } from '../src/db/db.module';
import { appointments, clinicSettings, messageTemplates, notifications, outboundMessages, patients, planItems, planOptions, treatmentPlans, users } from '../src/db/schema';
import { SEED_MESSAGES } from '../src/db/seed';
import { RecallService } from '../src/recall/recall.service';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const H = 3_600_000;
/** Şimdiden `hours` saat sonrası. Randevu gece yarısını geçemediği için 23:00 sonrasına denk gelirse bir saat geri alınır. */
const at = (hours: number) => {
  const t = new Date(Date.now() + hours * H);
  return toClinicLocal(t).time >= '23:00' ? new Date(t.getTime() - H) : t;
};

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
  const appt = (patientId: string, startsAt: Date, status: 'PLANLANDI' | 'GELDI' = 'PLANLANDI', doctorId = hekimId) =>
    db.insert(appointments).values({ patientId, doctorId, startsAt, endsAt: new Date(startsAt.getTime() + H / 2), status }).returning().then((r) => r[0].id);

  beforeAll(async () => {
    process.env.MESSAGE_DRIVER = 'kayit';
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    svc = app.get(RecallService);
    // Boş veritabanında (CI) şablon yoktur.
    await db.insert(messageTemplates).values(SEED_MESSAGES).onConflictDoNothing();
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
    await appt(pA, at(20));
    await appt(pB, at(30));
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
    await appt(pB, at(5));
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

  const messagesOf = (appointmentId: string) =>
    db.select().from(outboundMessages).where(eq(outboundMessages.appointmentId, appointmentId)).orderBy(outboundMessages.createdAt);
  const move = (id: string, body: object) => api().patch(`/api/appointments/${id}`).set(as(tA)).send({ offShiftConfirmed: true, ...body }).expect(200);
  const iso = (hours: number) => at(hours).toISOString();
  /** Taşınacak randevu kendi hekimiyle açılır: başka testin randevusuyla çakışmaz. */
  const movable = async (patientId: string, hours: number | Date) => {
    const [d] = await db.insert(users).values({ fullName: 'Dt. Taşıma', email: `ts-${crypto.randomUUID()}@test.local`, passwordHash: 'x', role: 'HEKIM' }).returning();
    uids.push(d.id);
    return appt(patientId, typeof hours === 'number' ? at(hours) : hours, 'PLANLANDI', d.id);
  };

  const flush = (minutes: number) => svc.sendPendingChanges(new Date(Date.now() + minutes * 60_000));
  const status = async (id: string) => (await db.select().from(appointments).where(eq(appointments.id, id)))[0].status;

  it('beklerken yeniden taşınırsa yalnız son saat için tek mesaj gider', async () => {
    const id = await movable(pA, 22);
    await svc.runReminders();
    await move(id, { startsAt: iso(40) });
    const last = iso(42);
    await move(id, { startsAt: last });
    await flush(11);
    const all = await messagesOf(id);
    expect(all.map((m) => m.kind)).toEqual(['RANDEVU_HATIRLATMA', 'RANDEVU_DEGISIKLIK']);
    expect(all[1].slotAt!.toISOString()).toBe(last);
  });

  it('eski saate geri taşınırsa mesaj gitmez; bağlantı ve onay geri gelir', async () => {
    const start = at(23);
    const id = await movable(pB, start);
    await svc.runReminders();
    const [first] = await messagesOf(id);
    await api().post(`/api/public/reminders/${first.token}`).send({ reply: 'ONAY' }).expect(201);
    await move(id, { startsAt: iso(44) });
    expect(await status(id)).toBe('PLANLANDI');
    await api().get(`/api/public/reminders/${first.token}`).expect(404);
    await move(id, { startsAt: start.toISOString() });
    await flush(11);
    await svc.runReminders();
    expect(await messagesOf(id)).toHaveLength(1);
    expect(await status(id)).toBe('ONAYLANDI');
    await api().get(`/api/public/reminders/${first.token}`).expect(200);
  });

  it('yalnız hekim değişince durum ve bağlantı aynı kalır, mesaj gitmez', async () => {
    const [other] = await db.insert(users).values({ fullName: 'Dt. Gizli Gece', email: `gg-${stamp}@test.local`, passwordHash: 'x', role: 'GECE_HEKIMI' }).returning();
    uids.push(other.id);
    const id = await movable(pY, 21);
    await svc.runReminders();
    const [first] = await messagesOf(id);
    await move(id, { doctorId: other.id });
    await flush(11);
    expect(await messagesOf(id)).toHaveLength(1);
    const v = await api().get(`/api/public/reminders/${first.token}`).expect(200);
    expect(JSON.stringify(v.body)).not.toContain('Dt.');
  });

  it('hastaya giden mesajlarda hekim adı yoktur', async () => {
    const sent = await db.select().from(outboundMessages).where(inArray(outboundMessages.patientId, pids));
    for (const m of sent) expect(m.body ?? '').not.toMatch(/Dt\.|Hatırlatma ile|\{hekim\}/);
    expect(renderMessage('randevunuz {hekim} ile oluşturuldu', {})).toBe('randevunuz oluşturuldu');
    expect(namesDoctor('Dt. Ali Veli sizi bekliyor', [])).toBe(true);
    expect(namesDoctor('Bersu Leylek sizi bekliyor', ['Dt. Bersu Leylek'])).toBe(true);
    expect(namesDoctor('Sayın {hasta}, {tarih} {saat} randevunuz var. {klinik}', ['Dt. Gece'])).toBe(false);
  });

  it('hatırlatma gittiyse taşımada onay düşer, eski bağlantı iptal olur, yeni saat bildirilir', async () => {
    const id = await movable(pN, 10);
    await svc.runReminders();
    const [first] = await messagesOf(id);
    await api().post(`/api/public/reminders/${first.token}`).send({ reply: 'ONAY' }).expect(201);

    // yalnız süre: durum ve bağlantı aynı kalır
    expect((await move(id, { durationMin: 45 })).body.status).toBe('ONAYLANDI');
    expect(await messagesOf(id)).toHaveLength(1);
    await api().get(`/api/public/reminders/${first.token}`).expect(200);

    expect((await move(id, { startsAt: iso(80) })).body.status).toBe('PLANLANDI');
    // 10 dakika dolmadan gitmez
    await flush(9);
    expect((await messagesOf(id)).at(-1)).toMatchObject({ status: 'BEKLIYOR', body: null });
    await flush(11);
    const all = await messagesOf(id);
    expect(all.map((m) => m.kind)).toEqual(['RANDEVU_HATIRLATMA', 'RANDEVU_DEGISIKLIK']);
    expect(all[1]).toMatchObject({ status: 'GONDERILDI' });
    expect(all[1].body).toContain('olarak değişti');
    expect(all[1].body).toContain(`/#r/${all[1].token}`);
    expect(all[1].body).not.toMatch(/₺|\bTL\b|ücret|fiyat/i);
    await api().get(`/api/public/reminders/${first.token}`).expect(404);
    await api().post(`/api/public/reminders/${first.token}`).send({ reply: 'ONAY' }).expect(404);
    await api().post(`/api/public/reminders/${all[1].token}`).send({ reply: 'ONAY' }).expect(201);

    // yeni saatin hatırlatma zamanı gelince normal hatırlatma da gider
    await svc.runReminders(new Date(Date.now() + 60 * H));
    const reminders = (await messagesOf(id)).filter((m) => m.kind === 'RANDEVU_HATIRLATMA');
    expect(reminders).toHaveLength(2);
    expect(reminders[1].slotAt).toEqual(all[1].slotAt);
  });

  it('pencere içine taşınan randevuya değişiklik mesajının üstüne hatırlatma gitmez', async () => {
    const id = await movable(pK, 12);
    await svc.runReminders();
    await move(id, { startsAt: iso(15) });
    await svc.runReminders();
    expect((await messagesOf(id)).map((m) => m.status)).toEqual(['GONDERILDI', 'BEKLIYOR']);
    await flush(11);
    await svc.runReminders();
    expect((await messagesOf(id)).map((m) => m.kind)).toEqual(['RANDEVU_HATIRLATMA', 'RANDEVU_DEGISIKLIK']);
  });

  it('hatırlatma gitmediyse mesaj atılmaz, normal zamanında yeni saatle gider', async () => {
    const id = await movable(pY, 100);
    await move(id, { startsAt: iso(120) });
    expect(await messagesOf(id)).toHaveLength(0);
    await svc.runReminders(new Date(Date.now() + 100 * H));
    const [m] = await messagesOf(id);
    expect(m.kind).toBe('RANDEVU_HATIRLATMA');
  });

  it('değişiklik şablonu olmayan kurulumda varsayılan metin gider', async () => {
    const own = await db.delete(messageTemplates).where(eq(messageTemplates.event, 'RANDEVU_DEGISIKLIK')).returning();
    try {
      const id = await movable(pA, 16);
      await svc.runReminders();
      await move(id, { startsAt: iso(18) });
      await flush(11);
      const m = (await messagesOf(id)).at(-1)!;
      expect(m).toMatchObject({ kind: 'RANDEVU_DEGISIKLIK', status: 'GONDERILDI' });
      expect(m.body).toContain('olarak değişti');
      expect(adIssues(m.body!)).toEqual([]);
      expect(m.body).toContain(`/#r/${m.token}`);
      await api().get(`/api/public/reminders/${m.token}`).expect(200);
    } finally {
      if (own.length) await db.insert(messageTemplates).values(own);
    }
  });

  it('0013 geçişi daha önce giden bağlantıları açık tutar', async () => {
    const id = await movable(pN, 19);
    await svc.runReminders();
    const [m] = await messagesOf(id);
    await db.update(outboundMessages).set({ slotAt: null }).where(eq(outboundMessages.id, m.id));
    await api().get(`/api/public/reminders/${m.token}`).expect(404);
    const migration = readFileSync('drizzle/0013_mesaj_saati.sql', 'utf8');
    const backfill = migration.split('--> statement-breakpoint').find((q) => q.includes('UPDATE'))!;
    await db.execute(sql.raw(backfill));
    await api().get(`/api/public/reminders/${m.token}`).expect(200);
  });

  it('reklam yasağına aykırı şablon kaydedilmez', async () => {
    const tY = await (async () => {
      const [y] = await db.insert(users).values({ fullName: 'Yön H', email: `yh-${stamp}@test.local`, passwordHash: await hashPassword(pw), role: 'YONETICI' }).returning();
      uids.push(y.id);
      return (await api().post('/api/auth/login').send({ email: `yh-${stamp}@test.local`, password: pw })).body.token as string;
    })();
    for (const body of ['Randevunuz {hekim} ile {tarih}.', 'Dt. Ali Veli sizi {tarih} bekliyor.']) {
      const r = await api().post('/api/message-templates').set(as(tY)).send({ event: 'RANDEVU_ONAY', channel: 'SMS', title: `Hekimli ${stamp}`, body, active: true }).expect(400);
      expect(JSON.stringify(r.body)).toContain('hekim adı');
    }
    await api().post('/api/message-templates').set(as(tY)).send({ event: 'DOGUM_GUNU', channel: 'SMS', title: `Doğum ${stamp}`, body: 'Doğum gününüze özel %20 indirim {hasta}', active: true }).expect(400);
  });
});
