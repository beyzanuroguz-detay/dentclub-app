import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { anamnesisDue, criticalAlerts, EMPTY_ANAMNESIS } from '@dentclub/shared';
import { eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { accessLogs, alertOverrides, patients, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const hekim = { email: `hekim-a-${stamp}@test.local`, password: pw };
const asistan = { email: `asistan-a-${stamp}@test.local`, password: pw };

describe('anamnez (DENT-7)', () => {
  let app: INestApplication;
  let db: Database;
  let tH: string;
  let tA: string;
  let pid: string;
  const userIds: string[] = [];
  const api = () => request(app.getHttpServer());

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
        { fullName: 'Dt. Anamnez', email: hekim.email, passwordHash: h, role: 'HEKIM' },
        { fullName: 'Asistan A', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
      ])
      .returning();
    userIds.push(...u.map((x) => x.id));
    const [p] = await db.insert(patients).values({ firstName: 'Anam', lastName: `Nez${stamp}`, phone: '5330001122', source: 'KAPIDAN' }).returning();
    pid = p.id;
    tH = (await api().post('/api/auth/login').send(hekim)).body.token;
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
  });

  afterAll(async () => {
    await db.delete(accessLogs).where(eq(accessLogs.patientId, pid));
    await db.delete(alertOverrides).where(eq(alertOverrides.patientId, pid));
    await db.delete(patients).where(like(patients.lastName, `%${stamp}%`));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('kritik uyarı kuralları ve 6 ay hatırlatması', () => {
    expect(criticalAlerts({ ...EMPTY_ANAMNESIS, allergies: ['PENISILIN'], medFlags: ['KAN_SULANDIRICI'], pregnancy: 'GEBE', pregnancyWeek: 12, infections: ['UCUK'] })).toEqual([
      'Penisilin alerjisi', 'Kan sulandırıcı kullanıyor', 'Gebe (12. hafta)', 'Aktif uçuk',
    ]);
    expect(criticalAlerts({ ...EMPTY_ANAMNESIS, diseases: ['TIROID'], smoking: 'DUZENLI' })).toEqual([]);
    expect(anamnesisDue(null)).toBe(true);
    expect(anamnesisDue(new Date(Date.now() - 200 * 86400_000).toISOString())).toBe(true);
    expect(anamnesisDue(new Date(Date.now() - 30 * 86400_000).toISOString())).toBe(false);
  });

  it('anamnezi olmayan hasta: hatırlatma açık', async () => {
    const r = await api().get(`/api/patients/${pid}/anamnesis`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(r.body).toMatchObject({ current: null, history: [], due: true });
  });

  it('asistan doldurur; her kayıt yeni sürüm; uyarılar karta ve listeye yansır', async () => {
    await api().post(`/api/patients/${pid}/anamnesis`).set('Authorization', `Bearer ${tA}`).send({ allergies: ['BILMEM'] }).expect(400);
    const v1 = await api()
      .post(`/api/patients/${pid}/anamnesis`)
      .set('Authorization', `Bearer ${tA}`)
      .send({ allergies: ['PENISILIN', 'PENISILIN'], medications: 'Coraspin 100', medFlags: ['KAN_SULANDIRICI'], smoking: 'YOK', cigarettesPerDay: 10 })
      .expect(201);
    expect(v1.body.current.version).toBe(1);
    expect(v1.body.current.data.allergies).toEqual(['PENISILIN']);
    expect(v1.body.current.data.cigarettesPerDay).toBeNull();
    expect(v1.body.due).toBe(false);
    const v2 = await api().post(`/api/patients/${pid}/anamnesis`).set('Authorization', `Bearer ${tA}`).send({ allergies: ['PENISILIN'] }).expect(201);
    expect(v2.body.history.map((h: { version: number }) => h.version)).toEqual([2, 1]);
    expect(v2.body.current.critical).toEqual(['Penisilin alerjisi']);
    const old = await api().get(`/api/patients/${pid}/anamnesis/1`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(old.body.critical).toContain('Kan sulandırıcı kullanıyor');

    const card = await api().get(`/api/patients/${pid}`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(card.body).toMatchObject({ alerts: ['Penisilin alerjisi'], anamnesisDue: false });
    const list = await api().get(`/api/patients/list?q=Nez${stamp}`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(list.body.items[0].alerts).toEqual(['Penisilin alerjisi']);
  });

  it('uyarıyı yalnız hekim, gerekçeyle geçer; gerekçe loglanır', async () => {
    await api().post(`/api/patients/${pid}/alerts/override`).set('Authorization', `Bearer ${tA}`).send({ reason: 'Hekim onayladı' }).expect(403);
    await api().post(`/api/patients/${pid}/alerts/override`).set('Authorization', `Bearer ${tH}`).send({ reason: 'ok' }).expect(400);
    const r = await api()
      .post(`/api/patients/${pid}/alerts/override`)
      .set('Authorization', `Bearer ${tH}`)
      .send({ reason: 'Alerji soruldu, penisilin yazılmayacak' })
      .expect(201);
    expect(r.body.overriddenToday).toMatchObject({ by: 'Dt. Anamnez', reason: 'Alerji soruldu, penisilin yazılmayacak' });
    const logs = await db.select().from(accessLogs).where(eq(accessLogs.patientId, pid));
    expect(logs.find((l) => l.action === 'anamnez:uyari-gecildi')?.detail).toBe('Alerji soruldu, penisilin yazılmayacak');
    // Başka kullanıcı için geçiş görünmez: uyarı onun ekranında açık kalır
    const asA = await api().get(`/api/patients/${pid}/anamnesis`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(asA.body.overriddenToday).toBeNull();
  });
});
