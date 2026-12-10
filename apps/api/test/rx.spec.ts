import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EMPTY_ANAMNESIS } from '@dentclub/shared';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { accessLogs, anamnesisRecords, patients, prescriptions, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const hekim = { email: `hekim-r-${stamp}@test.local`, password: pw };
const asistan = { email: `asistan-r-${stamp}@test.local`, password: pw };
const POST_OP = [
  { name: 'Amoklavin 1 gr tb.', boxes: 1, usage: '2x1' },
  { name: 'Apranax Forte 550 mg tb.', boxes: 1, usage: '2x1' },
];

describe('reçete (DENT-14)', () => {
  let app: INestApplication;
  let db: Database;
  let tH: string, tA: string, pid: string;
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
      { fullName: 'Dt. Reçete', email: hekim.email, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan R', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    userIds.push(...u.map((x) => x.id));
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Reçete', lastName: `Hasta${stamp}`, phone: '5330001122', source: 'KAPIDAN' }).returning();
    await db.insert(anamnesisRecords).values({ patientId: pid, version: 1, data: { ...EMPTY_ANAMNESIS, allergies: ['PENISILIN'] }, critical: ['Penisilin alerjisi'] });
    tH = (await api().post('/api/auth/login').send(hekim)).body.token;
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
  });

  afterAll(async () => {
    await db.delete(prescriptions).where(eq(prescriptions.patientId, pid));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(patients).where(eq(patients.id, pid));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('şablonlar gelir; asistan reçete yazamaz', async () => {
    const t = await api().get('/api/rx/templates').set(as(tH)).expect(200);
    expect(t.body.find((x: { name: string }) => x.name === 'Çekim sonrası').items).toHaveLength(3);
    await api().get('/api/rx/templates').set(as(tA)).expect(403);
  });

  it('penisilin alerjisinde gerekçesiz reçete reddedilir, gerekçeyle kayda girer', async () => {
    const bad = await api().post(`/api/patients/${pid}/prescriptions`).set(as(tH)).send({ diagnosis: 'Post op med', items: POST_OP }).expect(400);
    expect(bad.body.fields[0].field).toBe('overrideReason');
    const ok = await api().post(`/api/patients/${pid}/prescriptions`).set(as(tH)).send({ diagnosis: 'Post op med', items: POST_OP, overrideReason: 'Test dozu tolere etti' }).expect(201);
    expect(ok.body.conflicts.map((c: { kind: string }) => c.kind)).toEqual(['ALERJI']);
    expect(ok.body.overrideReason).toBe('Test dozu tolere etti');
    const s = await api().post(`/api/prescriptions/${ok.body.id}/sms`).set(as(tH)).expect(201);
    // Test modunda gerçek SMS gitmez: gönderildi işaretlenmez
    expect(s.body.smsTest).toBe(true);
    expect(s.body.smsAt).toBeNull();
    expect(s.body.smsText).toContain('Amoklavin 1 gr tb. 2x1');
    expect(s.body.smsText).not.toContain(s.body.doctor.name);
    const list = await api().get(`/api/patients/${pid}/prescriptions`).set(as(tH)).expect(200);
    expect(list.body).toHaveLength(1);
  });

  it('çakışma yoksa gerekçe istenmez', async () => {
    const r = await api().post(`/api/patients/${pid}/prescriptions`).set(as(tH)).send({ diagnosis: 'Pulpitis', items: [{ name: 'Parol 500 mg tb.', boxes: 2, usage: '3x1' }] }).expect(201);
    expect(r.body.conflicts).toEqual([]);
    await api().post(`/api/patients/${pid}/prescriptions`).set(as(tH)).send({ diagnosis: 'X', items: [] }).expect(400);
  });
});
