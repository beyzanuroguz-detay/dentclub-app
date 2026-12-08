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
import { accessLogs, appointments, messageTemplates, openingBalances, patients, planItems, planOptions, treatmentPlans, users } from '../src/db/schema';
import { seed } from '../src/db/seed';
import { filesToPrune, nextRun } from '../src/settings/backup.service';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const yon = { email: `yon-s-${stamp}@test.local`, password: pw };
const hekim = { email: `hek-s-${stamp}@test.local`, password: pw };
const tel = (n: number) => `539${String(stamp).slice(-6)}${n}`;

describe('ayarlar: erişim logu, mesaj şablonları, veri aktarımı, yedek (DENT-12)', () => {
  let app: INestApplication;
  let db: Database;
  let tY: string, tH: string;
  let docId: string;
  const userIds: string[] = [];
  const api = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const pids = async () => (await db.select({ id: patients.id }).from(patients).where(like(patients.lastName, `%${stamp}%`))).map((p) => p.id);

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    await seed(db);
    const h = await hashPassword(pw);
    const u = await db.insert(users).values([
      { fullName: `Dt. Ayar${stamp}`, email: yon.email, passwordHash: h, role: 'YONETICI' },
      { fullName: 'Dt. Hekim S', email: hekim.email, passwordHash: h, role: 'HEKIM' },
    ]).returning();
    userIds.push(...u.map((x) => x.id));
    docId = u[0].id;
    tY = (await api().post('/api/auth/login').send(yon)).body.token;
    tH = (await api().post('/api/auth/login').send(hekim)).body.token;
  });

  afterAll(async () => {
    const ids = await pids();
    if (ids.length) {
      await db.delete(openingBalances).where(inArray(openingBalances.patientId, ids));
      await db.delete(appointments).where(inArray(appointments.patientId, ids));
      const pl = await db.select({ id: treatmentPlans.id }).from(treatmentPlans).where(inArray(treatmentPlans.patientId, ids));
      if (pl.length) {
        const op = await db.select({ id: planOptions.id }).from(planOptions).where(inArray(planOptions.planId, pl.map((p) => p.id)));
        if (op.length) await db.delete(planItems).where(inArray(planItems.optionId, op.map((o) => o.id)));
        await db.delete(treatmentPlans).where(inArray(treatmentPlans.id, pl.map((p) => p.id)));
      }
      await db.delete(accessLogs).where(inArray(accessLogs.patientId, ids));
      await db.delete(patients).where(inArray(patients.id, ids));
    }
    await db.delete(messageTemplates).where(like(messageTemplates.title, `%${stamp}%`));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('ayar uçları yalnız yöneticiye açık', async () => {
    await api().get('/api/access-logs').set(as(tH)).expect(403);
    await api().get('/api/message-templates').set(as(tH)).expect(403);
    await api().post('/api/import/HASTA').set(as(tH)).send({ rows: [{ row: 2, values: {} }] }).expect(403);
    await api().get('/api/backup').set(as(tH)).expect(403);
  });

  it('hasta aktarımı: kontrol modunda yazmaz, hatalı satırı raporlar, tekrarı atlar', async () => {
    const rows = [
      { row: 2, values: { adSoyad: `Ayşe Nur Aktar${stamp}`, telefon: `0${tel(1)}`, dogumTarihi: '05.03.1990' } },
      { row: 3, values: { ad: 'Ali', soyad: `Aktar${stamp}`, telefon: tel(2), tc: '12345678901' } },
      { row: 4, values: { ad: 'Veli', soyad: `Aktar${stamp}`, telefon: '123' } },
      { row: 5, values: { ad: 'Ayşe Nur', soyad: `Aktar${stamp}`, telefon: tel(1) } },
    ];
    const dry = await api().post('/api/import/HASTA').set(as(tY)).send({ dryRun: true, rows }).expect(201);
    expect(dry.body).toMatchObject({ dryRun: true, created: 1, skipped: 1 });
    expect(dry.body.errors.map((e: { row: number }) => e.row)).toEqual([3, 4]);
    expect(await pids()).toHaveLength(0);

    const real = await api().post('/api/import/HASTA').set(as(tY)).send({ dryRun: false, rows }).expect(201);
    expect(real.body).toMatchObject({ created: 1, skipped: 1 });
    const [p] = await db.select().from(patients).where(like(patients.lastName, `%${stamp}%`));
    expect(p).toMatchObject({ firstName: 'Ayşe Nur', phone: tel(1), birthDate: '1990-03-05' });
    expect(p.note).toContain('TC eksik');
  });

  it('randevu, plan ve bakiye aktarımı hastayı telefondan, hekimi addan bulur', async () => {
    const who = { telefon: tel(1) };
    const ap = await api().post('/api/import/RANDEVU').set(as(tY)).send({ dryRun: false, rows: [
      { row: 2, values: { ...who, hekim: `Dt. Ayar${stamp}`, tarih: '10.01.2025', saat: '9:30', sure: '45' } },
      { row: 3, values: { ...who, hekim: 'Yok Böyle', tarih: '10.01.2025', saat: '10:30' } },
    ] }).expect(201);
    expect(ap.body).toMatchObject({ created: 1, errors: [{ row: 3 }] });
    const [a] = await db.select().from(appointments).where(eq(appointments.doctorId, docId));
    expect(a.status).toBe('TAMAMLANDI');
    expect(a.startsAt.toISOString()).toBe('2025-01-10T06:30:00.000Z');

    const pl = await api().post('/api/import/PLAN').set(as(tY)).send({ dryRun: false, rows: [
      { row: 2, values: { ...who, hekim: yon.email, kalem: 'Kanal tedavisi', dis: '36', tutar: '6.000,00', durum: 'Onaylandı' } },
      { row: 3, values: { ...who, hekim: yon.email, kalem: 'Zirkonyum kron', dis: '36', tutar: '9000' } },
      { row: 4, values: { ...who, hekim: yon.email, kalem: 'Dolgu', dis: '99', tutar: '100' } },
    ] }).expect(201);
    expect(pl.body).toMatchObject({ created: 2, errors: [{ row: 4 }] });
    const plans = await db.select().from(treatmentPlans).where(eq(treatmentPlans.doctorId, docId));
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ status: 'ONAYLANDI', title: 'Aktarılan plan' });
    expect(plans[0].chosenOptionId).toBeTruthy();

    const b = await api().post('/api/import/BAKIYE').set(as(tY)).send({ dryRun: false, rows: [{ row: 2, values: { ...who, tutar: '1.250,50' } }] }).expect(201);
    expect(b.body.created).toBe(1);
    const [ob] = await db.select().from(openingBalances).where(inArray(openingBalances.patientId, await pids()));
    expect(ob.amountKurus).toBe(125050);
  });

  it('randevu aktarımı çakışan satırları atlamaz, listeler', async () => {
    const row = (n: number, saat: string) => ({ row: n, values: { telefon: tel(1), hekim: `Dt. Ayar${stamp}`, tarih: '11.01.2025', saat, sure: '30' } });
    const send = (dryRun: boolean, rows: unknown[]) => api().post('/api/import/RANDEVU').set(as(tY)).send({ dryRun, rows }).expect(201);
    const rows = [row(2, '10:00'), row(3, '10:15'), row(4, '11:00')];
    const dry = await send(true, rows);
    expect(dry.body.conflicts).toEqual([{ row: 3, message: expect.stringContaining('dosyadaki satır 2') }]);
    const real = await send(false, rows);
    expect(real.body).toMatchObject({ created: 3, skipped: 0 });
    expect(real.body.conflicts).toHaveLength(1);
    const again = await send(true, [row(9, '11:00')]);
    expect(again.body.conflicts[0].message).toContain('kayıtlı randevu');
  });

  it('erişim logu hasta adıyla ve alanla filtrelenir; görüntüleme de loglanır', async () => {
    const [pid] = await pids();
    await api().get(`/api/patients/${pid}`).set(as(tY)).expect(200);
    const r = await api().get('/api/access-logs').query({ q: `Aktar${stamp}`, action: 'hasta' }).set(as(tY)).expect(200);
    expect(r.body.total).toBeGreaterThan(0);
    expect(r.body.items[0]).toMatchObject({ action: 'hasta:goruntule', user: { name: `Dt. Ayar${stamp}` }, patient: { id: pid } });
    const mine = await api().get('/api/access-logs').query({ userId: docId, action: 'log' }).set(as(tY)).expect(200);
    expect(mine.body.items[0].action).toBe('log:goruntule');
    await api().get('/api/access-logs').query({ from: '2025-1-1' }).set(as(tY)).expect(400);
  });

  it('mesaj şablonu: tanımsız değişken reddedilir, başlık tekil; kanal ayarı doğrulanır', async () => {
    const t = { event: 'RANDEVU_HATIRLATMA', channel: 'SMS', title: `Hatırlatma ${stamp}`, body: 'Sayın {hasta}, {tarih} {saat} randevunuz var.', active: true };
    const bad = await api().post('/api/message-templates').set(as(tY)).send({ ...t, body: 'Sayın {isim}, randevunuz var.' }).expect(400);
    expect(bad.body.fields[0].message).toContain('{isim}');
    const ok = await api().post('/api/message-templates').set(as(tY)).send(t).expect(201);
    await api().post('/api/message-templates').set(as(tY)).send(t).expect(409);
    await api().put(`/api/message-templates/${ok.body.id}`).set(as(tY)).send({ ...t, active: false }).expect(200);

    const ch = (await api().get('/api/settings/channels').set(as(tY)).expect(200)).body;
    expect(ch.reminderHours).toBeGreaterThan(0);
    const e = await api().put('/api/settings/channels').set(as(tY)).send({ ...ch, whatsapp: { enabled: true, number: '' } }).expect(400);
    expect(e.body.fields[0].field).toBe('whatsapp.number');
    await api().put('/api/settings/channels').set(as(tY)).send({ ...ch, reminderHours: 24 }).expect(200);
  });

  it('yedek: durum döner, klasör yoksa elle yedek reddedilir', async () => {
    const prev = process.env.BACKUP_DIR;
    delete process.env.BACKUP_DIR;
    const s = await api().get('/api/backup').set(as(tY)).expect(200);
    expect(s.body).toMatchObject({ enabled: false, hour: 3 });
    await api().post('/api/backup').set(as(tY)).expect(400);
    if (prev) process.env.BACKUP_DIR = prev;
  });

  it('yedek zamanlama ve saklama kuralı', () => {
    expect(nextRun(3, new Date('2026-12-07T10:00:00Z')).toISOString()).toBe('2026-12-08T00:00:00.000Z');
    expect(nextRun(3, new Date('2026-12-06T23:00:00Z')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
    const names = ['dentclub-20261201-0300.dump', 'dentclub-20261203-0300.dump', 'dentclub-20261202-0300.dump', 'notlar.txt'];
    expect(filesToPrune(names, 2)).toEqual(['dentclub-20261201-0300.dump']);
  });
});
