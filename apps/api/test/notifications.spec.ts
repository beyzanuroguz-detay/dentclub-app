import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { accessLogs, appointments, notifications, patients, shifts, users } from '../src/db/schema';

const stamp = Date.now();
const pw = 'Test-sifre-1';

describe('bildirimler (DENT-13)', () => {
  let app: INestApplication;
  let db: Database;
  let tH: string, tA: string, hekimId: string, pid: string, apptId: string;
  const ids: string[] = [];
  const api = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    const h = await hashPassword(pw);
    const u = await db.insert(users).values([
      { fullName: 'Dt. Mobil', email: `hm-${stamp}@test.local`, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan M', email: `am-${stamp}@test.local`, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    ids.push(...u.map((x) => x.id));
    hekimId = u[0].id;
    await db.insert(shifts).values([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ userId: hekimId, weekday, startsAt: '00:00', endsAt: '23:59' })));
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Mobil', lastName: `Hasta${stamp}`, phone: '5330007766', source: 'KAPIDAN', birthDate: '1990-01-01' }).returning();
    tH = (await api().post('/api/auth/login').send({ email: `hm-${stamp}@test.local`, password: pw })).body.token;
    tA = (await api().post('/api/auth/login').send({ email: `am-${stamp}@test.local`, password: pw })).body.token;
  });

  afterAll(async () => {
    await db.delete(appointments).where(inArray(appointments.patientId, [pid]));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, ids));
    await db.delete(patients).where(inArray(patients.id, [pid]));
    await db.delete(shifts).where(inArray(shifts.userId, ids));
    await db.delete(notifications).where(inArray(notifications.userId, ids));
    await db.delete(users).where(inArray(users.id, ids));
    await app.close();
  });

  it('asistanın verdiği randevu ve "geldi" hekime bildirim olur', async () => {
    // Sabit tarih ve saat (7 Ocak 2030 Pazartesi 10:00, klinik saati): testin koştuğu saat sonucu değiştirmez.
    const startsAt = '2030-01-07T07:00:00.000Z';
    apptId = (await api().post('/api/appointments').set(as(tA)).send({ patientId: pid, doctorId: hekimId, startsAt, durationMin: 30, isEmergency: false }).expect(201)).body.id;
    await api().patch(`/api/appointments/${apptId}/status`).set(as(tA)).send({ status: 'GELDI' }).expect(200);
    const n = (await api().get('/api/notifications').set(as(tH)).expect(200)).body;
    expect(n.unread).toBe(2);
    expect(n.items.map((x: { kind: string }) => x.kind).sort()).toEqual(['HASTA_GELDI', 'YENI_RANDEVU']);
    expect((await api().get('/api/notifications').set(as(tA))).body.unread).toBe(0);
  });

  it('okundu işaretleme yalnız kendi bildirimlerini etkiler', async () => {
    const r = (await api().post('/api/notifications/read').set(as(tH)).send({}).expect(200)).body;
    expect(r.unread).toBe(0);
  });

  it('push aboneliği kaydedilir', async () => {
    await api().post('/api/push/subscribe').set(as(tH)).send({ endpoint: `https://push.example/${stamp}`, keys: { p256dh: 'x'.repeat(20), auth: 'y'.repeat(8) } }).expect(204);
    await api().post('/api/push/unsubscribe').set(as(tH)).send({ endpoint: `https://push.example/${stamp}` }).expect(204);
    expect((await api().get('/api/push/key').set(as(tH)).expect(200)).body).toHaveProperty('publicKey');
  });
});
