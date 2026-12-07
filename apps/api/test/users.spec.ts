import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inArray, like } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { accessLogs, shifts, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const admin = { email: `admin-u-${stamp}@test.local`, password: pw };
const asst = { email: `asistan-u-${stamp}@test.local`, password: pw };

describe('kullanıcı ve rol yönetimi (DENT-40)', () => {
  let app: INestApplication;
  let db: Database;
  let tAdmin: string;
  let adminId: string;
  let newId: string;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    await seed(db);
    const h = await hashPassword(pw);
    const rows = await db
      .insert(users)
      .values([
        { fullName: 'Admin U', email: admin.email, passwordHash: h, role: 'YONETICI' },
        { fullName: 'Asistan U', email: asst.email, passwordHash: h, role: 'ASISTAN' },
      ])
      .returning();
    adminId = rows[0].id;
    tAdmin = (await api().post('/api/auth/login').send(admin)).body.token;
  });

  afterAll(async () => {
    const ids = (await db.select({ id: users.id }).from(users).where(like(users.email, `%-u-${stamp}@test.local`))).map((u) => u.id);
    await db.delete(accessLogs).where(inArray(accessLogs.userId, ids));
    await db.delete(shifts).where(inArray(shifts.userId, ids));
    await db.delete(users).where(inArray(users.id, ids));
    await app.close();
  });

  it('yalnız yönetici kullanıcıları görür', async () => {
    const tAsst = (await api().post('/api/auth/login').send(asst)).body.token;
    await api().get('/api/users').set('Authorization', `Bearer ${tAsst}`).expect(403);
    const r = await api().get('/api/users').set('Authorization', `Bearer ${tAdmin}`).expect(200);
    expect(r.body.some((u: { email: string }) => u.email === admin.email)).toBe(true);
  });

  it('yeni hekim vardiyasıyla eklenir; şifre ve vardiya doğrulanır', async () => {
    const body = {
      fullName: 'Dt. Yeni Hekim', email: `hekim-u-${stamp}@test.local`, role: 'HEKIM', active: true,
      shifts: [{ weekday: 1, startsAt: '09:00', endsAt: '18:00' }, { weekday: 1, startsAt: '17:00', endsAt: '20:00' }], password: 'kisa',
    };
    const bad = await api().post('/api/users').set('Authorization', `Bearer ${tAdmin}`).send(body).expect(400);
    expect(bad.body.fields.map((f: { field: string }) => f.field)).toEqual(expect.arrayContaining(['password', 'shifts']));
    const ok = await api()
      .post('/api/users')
      .set('Authorization', `Bearer ${tAdmin}`)
      .send({ ...body, password: 'Ilk-sifre-123', shifts: [{ weekday: 1, startsAt: '09:00', endsAt: '18:00' }] })
      .expect(201);
    newId = ok.body.id;
    expect(ok.body.shifts).toEqual([{ weekday: 1, startsAt: '09:00', endsAt: '18:00' }]);
    await api().post('/api/auth/login').send({ email: body.email, password: 'Ilk-sifre-123' }).expect(200);
    await api().post('/api/users').set('Authorization', `Bearer ${tAdmin}`).send({ ...body, password: 'Ilk-sifre-123', shifts: [] }).expect(409);
  });

  it('rol değişikliği ve pasifleştirme anında geçerli olur', async () => {
    const email = `hekim-u-${stamp}@test.local`;
    const t = (await api().post('/api/auth/login').send({ email, password: 'Ilk-sifre-123' })).body.token;
    await api().get('/api/users').set('Authorization', `Bearer ${t}`).expect(403);
    const up = { fullName: 'Dt. Yeni Hekim', email, role: 'YONETICI', active: true, shifts: [] };
    await api().put(`/api/users/${newId}`).set('Authorization', `Bearer ${tAdmin}`).send(up).expect(200);
    await api().get('/api/users').set('Authorization', `Bearer ${t}`).expect(200); // aynı token, yeni rol
    await api().put(`/api/users/${newId}`).set('Authorization', `Bearer ${tAdmin}`).send({ ...up, active: false }).expect(200);
    await api().get('/api/auth/me').set('Authorization', `Bearer ${t}`).expect(401);
    await api().post('/api/auth/login').send({ email, password: 'Ilk-sifre-123' }).expect(401);
  });

  it('yönetici kendini pasifleştiremez ya da rolünü düşüremez', async () => {
    const me = { fullName: 'Admin U', email: admin.email, role: 'HEKIM', active: true, shifts: [] };
    await api().put(`/api/users/${adminId}`).set('Authorization', `Bearer ${tAdmin}`).send(me).expect(400);
    await api().put(`/api/users/${adminId}`).set('Authorization', `Bearer ${tAdmin}`).send({ ...me, role: 'YONETICI', active: false }).expect(400);
  });

  it('şifre sıfırlama ve erişim izi', async () => {
    await api().post(`/api/users/${newId}/password`).set('Authorization', `Bearer ${tAdmin}`).send({ password: 'Yeni-sifre-456' }).expect(204);
    const logs = await db.select().from(accessLogs).where(inArray(accessLogs.userId, [adminId]));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['kullanici:olustur', 'kullanici:guncelle', 'kullanici:sifre-sifirla']));
  });
});
