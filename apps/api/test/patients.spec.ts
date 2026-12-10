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
import { accessLogs, institutions, patients, users } from '../src/db/schema';
import { seed } from '../src/db/seed';
import { isValidTc } from '../src/patients/patient.schema';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const asistan = { email: `asistan-h-${stamp}@test.local`, password: pw };
const yonetici = { email: `yonetici-h-${stamp}@test.local`, password: pw };
const TC = '10000000146'; // geçerli kontrol haneli test numarası
const SIG = 'data:image/png;base64,iVBORw0KGgo=';
const base = { firstName: 'Ece', lastName: `Test${stamp}`, phone: '0533 444 55 66', source: 'KAPIDAN' };

describe('hasta API (DENT-6)', () => {
  let app: INestApplication;
  let db: Database;
  let tA: string;
  let tY: string;
  let patientId: string;
  let institutionId: string;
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
    const rows = await db
      .insert(users)
      .values([
        { fullName: 'Asistan H', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
        { fullName: 'Yönetici H', email: yonetici.email, passwordHash: h, role: 'YONETICI' },
      ])
      .returning();
    userIds.push(...rows.map((r) => r.id));
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
    tY = (await api().post('/api/auth/login').send(yonetici)).body.token;
  });

  afterAll(async () => {
    const pids = (await db.select({ id: patients.id }).from(patients).where(like(patients.lastName, `%${stamp}%`))).map((p) => p.id);
    if (pids.length) {
      await db.delete(accessLogs).where(inArray(accessLogs.patientId, pids));
      await db.delete(patients).where(inArray(patients.id, pids));
    }
    await db.delete(institutions).where(like(institutions.name, `%${stamp}%`));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('TC kontrol hanesi doğrulanır', () => {
    expect(isValidTc(TC)).toBe(true);
    expect(isValidTc('12345678901')).toBe(false);
  });

  it('TC yoksa, çocukta veli yoksa kayıt reddedilir; yabancı uyrukluda TC/pasaport isteğe bağlı', async () => {
    const r1 = await api().post('/api/patients').set('Authorization', `Bearer ${tA}`).send(base);
    expect(r1.status).toBe(400);
    expect(r1.body.fields.map((f: { field: string }) => f.field)).toContain('nationalId');

    const kid = await api()
      .post('/api/patients')
      .set('Authorization', `Bearer ${tA}`)
      .send({ ...base, nationalId: TC, birthDate: '2018-05-01' });
    expect(kid.body.fields.map((f: { field: string }) => f.field)).toEqual(expect.arrayContaining(['guardianName', 'guardianPhone']));

    // Yabancı işaretli değilse pasaport tek başına yetmez
    const noFlag = await api().post('/api/patients').set('Authorization', `Bearer ${tA}`).send({ ...base, passportNo: `P${stamp}` });
    expect(noFlag.body.fields.map((f: { field: string }) => f.field)).toContain('nationalId');
    const foreign = await api().post('/api/patients').set('Authorization', `Bearer ${tA}`).send({ ...base, lastName: `Yabanci${stamp}`, phone: '5329998877', foreign: true });
    expect(foreign.status).toBe(201);
    expect(foreign.body.nationalId).toBeNull();
  });

  it('asistan kurum bağlayamaz; yönetici kurum tanımlar', async () => {
    const inst = await api()
      .post('/api/institutions')
      .set('Authorization', `Bearer ${tY}`)
      .send({ name: `Kurum ${stamp}`, note: '%15 indirim' })
      .expect(201);
    institutionId = inst.body.id;
    await api().get('/api/institutions').set('Authorization', `Bearer ${tA}`).expect(403);
    const r = await api()
      .post('/api/patients')
      .set('Authorization', `Bearer ${tA}`)
      .send({ ...base, nationalId: TC, institutionId });
    expect(r.status).toBe(403);
  });

  it('tam kayıt, kart ve erişim izi', async () => {
    const r = await api()
      .post('/api/patients')
      .set('Authorization', `Bearer ${tY}`)
      .send({ ...base, nationalId: TC, institutionId, billingTaxNo: '1234567890', note: 'Diş eti hassas' })
      .expect(201);
    patientId = r.body.id;
    expect(r.body.phone).toBe('5334445566');
    expect(r.body.institution.name).toBe(`Kurum ${stamp}`);
    expect(r.body.kvkk).toBeNull();
    expect(r.body.visitState).toBe('YOK');

    const asA = await api().get(`/api/patients/${patientId}`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(asA.body.institution).toBeNull(); // gizli

    const logs = await db.select().from(accessLogs).where(eq(accessLogs.patientId, patientId));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['hasta:olustur', 'hasta:goruntule']));
  });

  it('aynı TC ile ikinci kayıt 409', async () => {
    const r = await api().post('/api/patients').set('Authorization', `Bearer ${tA}`).send({ ...base, lastName: `B${stamp}`, nationalId: TC });
    expect(r.status).toBe(409);
    expect(r.body.existing.id).toBe(patientId);
  });

  it('asistan güncellerken gizli kurum bağlantısı korunur', async () => {
    const r = await api()
      .put(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${tA}`)
      .send({ ...base, nationalId: TC, email: 'ece@example.com' })
      .expect(200);
    expect(r.body.email).toBe('ece@example.com');
    const [row] = await db.select({ i: patients.institutionId }).from(patients).where(eq(patients.id, patientId));
    expect(row.i).toBe(institutionId);
  });

  it('KVKK onayı imzayla kaydedilir, ticari ileti izni ayrı', async () => {
    await api().post(`/api/patients/${patientId}/kvkk`).set('Authorization', `Bearer ${tA}`).send({ signature: '', marketingConsent: true }).expect(400);
    const r = await api()
      .post(`/api/patients/${patientId}/kvkk`)
      .set('Authorization', `Bearer ${tA}`)
      .send({ signature: SIG, marketingConsent: false })
      .expect(201);
    expect(r.body.kvkk.by).toBe('Asistan H');
    expect(r.body.kvkk.hasSignature).toBe(true);
    expect(r.body.marketingConsent).toBe(false);
    const s = await api().get(`/api/patients/${patientId}/kvkk/signature`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(s.body.signature).toBe(SIG);
  });

  it('liste: arama, KVKK eksik filtresi, sayfalama', async () => {
    const r = await api().get(`/api/patients/list?q=Test${stamp}`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(r.body.total).toBe(1);
    expect(r.body.items[0]).toMatchObject({ id: patientId, kvkk: true, visitState: 'YOK' });
    const k = await api().get(`/api/patients/list?q=Test${stamp}&filter=kvkk-eksik`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(k.body.total).toBe(0);
    await api().get('/api/patients/list?pageSize=500').set('Authorization', `Bearer ${tA}`).expect(400);
  });
});
