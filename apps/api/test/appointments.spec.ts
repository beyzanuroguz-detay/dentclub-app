import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { accessLogs, appointments, patients, shifts, units, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const asistan = { email: `asistan-r-${stamp}@test.local`, password: 'Asistan-sifre-1' };
// 2027-01-04 Pazartesi
const at = (hm: string) => `2027-01-04T${hm}:00+03:00`;

describe('randevu API', () => {
  let app: INestApplication;
  let db: Database;
  let token: string;
  let doctorId: string;
  let unitId: string;
  let patientId: string;
  const userIds: string[] = [];

  const api = () => request(app.getHttpServer());
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    await seed(db);

    const [a, d] = await db
      .insert(users)
      .values([
        { fullName: 'Asistan R', email: asistan.email, passwordHash: await hashPassword(asistan.password), role: 'ASISTAN' },
        { fullName: 'Dt. Test Randevu', email: `hekim-r-${stamp}@test.local`, passwordHash: 'x', role: 'HEKIM' },
      ])
      .returning();
    userIds.push(a.id, d.id);
    doctorId = d.id;
    await db.insert(shifts).values({ userId: doctorId, weekday: 1, startsAt: '09:00', endsAt: '18:00' });
    [{ id: unitId }] = await db.select({ id: units.id }).from(units).where(eq(units.name, 'Ünit 1'));
    token = (await api().post('/api/auth/login').send(asistan)).body.token;
  });

  afterAll(async () => {
    const pids = (await db.select({ id: patients.id }).from(patients).where(eq(patients.phone, '5321112233'))).map((p) => p.id);
    if (pids.length) {
      await db.delete(appointments).where(inArray(appointments.patientId, pids));
      await db.delete(accessLogs).where(inArray(accessLogs.patientId, pids));
      await db.delete(patients).where(inArray(patients.id, pids));
    }
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(shifts).where(eq(shifts.userId, doctorId));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('hızlı hasta kaydı: kaynak zorunlu, telefon normalize edilir', async () => {
    const bad = await auth(api().post('/api/patients/quick')).send({ firstName: 'Zeynep', lastName: 'Kaya', phone: '0532 111 22 33' });
    expect(bad.status).toBe(400);
    expect(bad.body.fields.map((f: { field: string }) => f.field)).toContain('source');

    const ok = await auth(api().post('/api/patients/quick'))
      .send({ firstName: 'Zeynep', lastName: 'Kaya', phone: '0532 111 22 33', source: 'TAVSIYE', referredBy: 'Ali Bey' })
      .expect(201);
    expect(ok.body.phone).toBe('5321112233');
    patientId = ok.body.id;
  });

  it('aynı hasta ikinci kez kaydedilmez, mevcut kayıt döner', async () => {
    const res = await auth(api().post('/api/patients/quick'))
      .send({ firstName: 'Zeynep', lastName: 'Kaya', phone: '5321112233', source: 'KAPIDAN' })
      .expect(409);
    expect(res.body.existing.id).toBe(patientId);
  });

  it('hasta arama telefon ve isimle bulur', async () => {
    const byPhone = await auth(api().get('/api/patients').query({ q: '532111' })).expect(200);
    expect(byPhone.body.map((p: { id: string }) => p.id)).toContain(patientId);
    const byName = await auth(api().get('/api/patients').query({ q: 'zeynep kay' })).expect(200);
    expect(byName.body.map((p: { id: string }) => p.id)).toContain(patientId);
  });

  it('randevu süresi işlem tipinden gelir', async () => {
    const meta = await auth(api().get('/api/meta')).expect(200);
    const muayene = meta.body.procedureTypes.find((p: { name: string }) => p.name === 'Muayene');
    const res = await auth(api().post('/api/appointments'))
      .send({ patientId, doctorId, unitId, procedureTypeId: muayene.id, startsAt: at('10:00') })
      .expect(201);
    expect(new Date(res.body.endsAt).getTime() - new Date(res.body.startsAt).getTime()).toBe(20 * 60_000);
    expect(res.body.status).toBe('PLANLANDI');
  });

  it('vardiya dışına randevu verilmez', async () => {
    const res = await auth(api().post('/api/appointments')).send({ patientId, doctorId, startsAt: at('19:00') });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('vardiya');
    expect(res.body.fields[0].field).toBe('offShift');
  });

  it('hekim ve ünit çakışması engellenir', async () => {
    const d = await auth(api().post('/api/appointments')).send({ patientId, doctorId, startsAt: at('10:10'), durationMin: 30 });
    expect(d.status).toBe(409);
    expect(d.body.message).toContain('Hekim');
  });

  it('çakışma acil hastada ve mesai onayıyla da reddedilir', async () => {
    for (const extra of [{ isEmergency: true }, { offShiftConfirmed: true }]) {
      const r = await auth(api().post('/api/appointments')).send({ patientId, doctorId, unitId, startsAt: at('10:05'), durationMin: 15, ...extra });
      expect(r.status).toBe(409);
    }
  });

  it('acil hasta boş saate mesai dışında da alınır', async () => {
    await auth(api().post('/api/appointments'))
      .send({ patientId, doctorId, startsAt: at('08:00'), durationMin: 15, isEmergency: true })
      .expect(201);
  });

  it('durum akışı: planlandı → geldi → odada → tamamlandı; geri dönüş yok', async () => {
    const list = await auth(api().get('/api/appointments').query({ date: '2027-01-04' })).expect(200);
    const id = list.body.find((a: { isEmergency: boolean }) => !a.isEmergency).id;
    for (const s of ['GELDI', 'ODADA', 'TAMAMLANDI']) {
      const r = await auth(api().patch(`/api/appointments/${id}/status`)).send({ status: s }).expect(200);
      expect(r.body.status).toBe(s);
    }
    await auth(api().patch(`/api/appointments/${id}/status`)).send({ status: 'PLANLANDI' }).expect(400);
  });

  it('iptal için neden zorunlu', async () => {
    const list = await auth(api().get('/api/appointments').query({ date: '2027-01-04' })).expect(200);
    const id = list.body.find((a: { isEmergency: boolean }) => a.isEmergency).id;
    await auth(api().patch(`/api/appointments/${id}/status`)).send({ status: 'IPTAL' }).expect(400);
    await auth(api().patch(`/api/appointments/${id}/status`)).send({ status: 'IPTAL', cancelReason: 'Hasta aradı' }).expect(200);
  });

  it('günlük liste hasta erişim loguna yazılır', async () => {
    const logs = await db.select().from(accessLogs).where(eq(accessLogs.userId, userIds[0]));
    expect(logs.some((l) => l.action === 'randevu:listele')).toBe(true);
  });

  it('pano bugünün özetini döner', async () => {
    const res = await auth(api().get('/api/dashboard/today')).expect(200);
    expect(res.body.counts).toHaveProperty('total');
    expect(res.body.units.length).toBeGreaterThanOrEqual(3);
  });

  const logs = (action: string) => db.select().from(accessLogs).where(and(eq(accessLogs.userId, userIds[0]), eq(accessLogs.action, action)));
  const create = (body: object) => auth(api().post('/api/appointments')).send({ patientId, doctorId, ...body });
  const move = (id: string, body: object) => auth(api().patch(`/api/appointments/${id}`)).send(body);

  it('mesai dışı randevu onayla kabul edilir ve onaylayan loglanır', async () => {
    const before = (await logs('randevu:mesai-disi')).length;
    await create({ startsAt: at('20:00'), durationMin: 30, offShiftConfirmed: true }).expect(201);
    const rows = await logs('randevu:mesai-disi');
    expect(rows.length).toBe(before + 1);
    expect(rows.at(-1)!.patientId).toBe(patientId);
  });

  it('taşıma: saat ve süre değişir, kendi saatiyle çakışmaz, loglanır', async () => {
    const a = (await create({ startsAt: at('13:00'), durationMin: 30 }).expect(201)).body;
    const longer = await move(a.id, { durationMin: 45 }).expect(200);
    expect(Date.parse(longer.body.endsAt) - Date.parse(longer.body.startsAt)).toBe(45 * 60_000);
    const moved = await move(a.id, { startsAt: at('13:15') }).expect(200);
    expect(moved.body.startsAt).toBe(new Date(at('13:15')).toISOString());
    expect(Date.parse(moved.body.endsAt) - Date.parse(moved.body.startsAt)).toBe(45 * 60_000);
    expect((await logs('randevu:tasi')).length).toBe(2);
  });

  it('taşıma: dolu saate onayla bile gidilmez, mesai dışı onay ister', async () => {
    const a = (await create({ startsAt: at('15:00'), durationMin: 30 }).expect(201)).body;
    await create({ startsAt: at('16:00'), durationMin: 30 }).expect(201);
    await move(a.id, { startsAt: at('16:15'), offShiftConfirmed: true }).expect(409);
    const off = await move(a.id, { startsAt: at('21:00') }).expect(400);
    expect(off.body.fields[0].field).toBe('offShift');
    await move(a.id, { startsAt: at('21:00'), offShiftConfirmed: true }).expect(200);
    await move(a.id, {}).expect(400);
  });

  it('eşzamanlı iki istekten yalnız biri aynı saati alır', async () => {
    const r = await Promise.all([1, 2, 3, 4].map(() => create({ startsAt: at('17:00'), durationMin: 30 })));
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409, 409]);
  });

  it('boşalan saat dolduysa "gelmedi" randevusu yeniden planlanamaz', async () => {
    const a = (await create({ startsAt: at('11:00'), durationMin: 30 }).expect(201)).body;
    await auth(api().patch(`/api/appointments/${a.id}/status`)).send({ status: 'GELMEDI' }).expect(200);
    await create({ startsAt: at('11:00'), durationMin: 30 }).expect(201);
    await auth(api().patch(`/api/appointments/${a.id}/status`)).send({ status: 'PLANLANDI' }).expect(409);
  });

  it('tarih aralığı tek log satırıyla listelenir', async () => {
    const before = (await logs('randevu:listele')).length;
    const r = await auth(api().get('/api/appointments').query({ from: '2026-12-28', to: '2027-01-31' })).expect(200);
    expect(r.body.some((a: { patient: { id: string } }) => a.patient.id === patientId)).toBe(true);
    expect((await logs('randevu:listele')).length).toBe(before + 1);
    await auth(api().get('/api/appointments').query({ from: '2027-02-01', to: '2027-01-01' })).expect(400);
    await auth(api().get('/api/appointments').query({ from: '2027-01-01', to: '2027-03-01' })).expect(400);
  });

  it('dolu hekim ve ünit reddedilir, boş hekim ve ünite aynı saate alınır', async () => {
    const [other] = await db.insert(users).values({ fullName: 'Dt. Boş', email: `hekim-b-${stamp}@test.local`, passwordHash: 'x', role: 'HEKIM' }).returning();
    userIds.push(other.id);
    const unit2 = (await db.select({ id: units.id }).from(units).where(eq(units.name, 'Ünit 2')))[0].id;
    const busy = { startsAt: at('14:00'), durationMin: 30, isEmergency: true };
    await create({ ...busy, unitId }).expect(201);
    await create({ ...busy, unitId: unit2 }).expect(409);
    await create({ ...busy, doctorId: other.id, unitId }).expect(409);
    await create({ ...busy, doctorId: other.id, unitId: unit2 }).expect(201);
  });
});
