import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray, like } from 'drizzle-orm';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { accessLogs, examinations, patientImages, patients, toothRecords, users } from '../src/db/schema';
import { seed } from '../src/db/seed';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const hekim = { email: `hekim-d-${stamp}@test.local`, password: pw };
const asistan = { email: `asistan-d-${stamp}@test.local`, password: pw };
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const uploadDir = mkdtempSync(join(tmpdir(), 'dentclub-img-'));

describe('muayene, FDI şema, görüntüler (DENT-8)', () => {
  let app: INestApplication;
  let db: Database;
  let tH: string;
  let tA: string;
  let pid: string;
  let cariesId: string;
  let imageId: string;
  const userIds: string[] = [];
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    process.env.UPLOAD_DIR = uploadDir;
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
        { fullName: 'Dt. Şema', email: hekim.email, passwordHash: h, role: 'HEKIM' },
        { fullName: 'Asistan D', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
      ])
      .returning();
    userIds.push(...u.map((x) => x.id));
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Diş', lastName: `Şema${stamp}`, phone: '5330002233', source: 'KAPIDAN' }).returning();
    tH = (await api().post('/api/auth/login').send(hekim)).body.token;
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
  });

  afterAll(async () => {
    await db.delete(toothRecords).where(eq(toothRecords.patientId, pid));
    await db.delete(examinations).where(eq(examinations.patientId, pid));
    await db.delete(patientImages).where(eq(patientImages.patientId, pid));
    await db.delete(accessLogs).where(eq(accessLogs.patientId, pid));
    await db.delete(patients).where(like(patients.lastName, `%${stamp}%`));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
    rmSync(uploadDir, { recursive: true, force: true });
  });

  it('muayeneyi yalnız hekim yazar; FDI numarası doğrulanır', async () => {
    const body = { complaint: 'Sol altta ağrı', findings: '36 derin çürük', records: [{ tooth: 19, kind: 'MEVCUT', status: 'CURUK' }] };
    await api().post(`/api/patients/${pid}/examinations`).set('Authorization', `Bearer ${tA}`).send(body).expect(403);
    const bad = await api().post(`/api/patients/${pid}/examinations`).set('Authorization', `Bearer ${tH}`).send(body).expect(400);
    expect(bad.body.fields[0].field).toBe('records.0.tooth');
  });

  it('muayene + mevcut durum ve plan kayıtları; yüzey/malzeme yalnız gerekli durumda', async () => {
    const r = await api()
      .post(`/api/patients/${pid}/examinations`)
      .set('Authorization', `Bearer ${tH}`)
      .send({
        complaint: 'Sol altta ağrı',
        findings: '36 derin çürük, 46 eski dolgu',
        records: [
          { tooth: 36, kind: 'MEVCUT', status: 'CURUK', surfaces: ['O', 'D', 'O'], material: 'yok sayılır' },
          { tooth: 46, kind: 'MEVCUT', status: 'DOLGU', surfaces: ['O'], material: '3M Filtek Z550' },
          { tooth: 36, kind: 'PLAN', status: 'KANAL' },
          { tooth: 85, kind: 'MEVCUT', status: 'EKSIK', surfaces: ['M'] },
        ],
      })
      .expect(201);
    expect(r.body.doctor.name).toBe('Dt. Şema');
    const caries = r.body.records.find((x: { tooth: number; kind: string }) => x.tooth === 36 && x.kind === 'MEVCUT');
    cariesId = caries.id;
    expect(caries).toMatchObject({ surfaces: ['O', 'D'], material: null });
    expect(r.body.records.find((x: { tooth: number }) => x.tooth === 46).material).toBe('3M Filtek Z550');
    expect(r.body.records.find((x: { tooth: number }) => x.tooth === 85).surfaces).toEqual([]);
  });

  it('kayıt kapatılınca şemadan çıkar, diş geçmişinde kalır', async () => {
    await api().post(`/api/tooth-records/${cariesId}/close`).set('Authorization', `Bearer ${tA}`).expect(403);
    await api().post(`/api/tooth-records/${cariesId}/close`).set('Authorization', `Bearer ${tH}`).expect(201);
    await api().post(`/api/tooth-records/${cariesId}/close`).set('Authorization', `Bearer ${tH}`).expect(404);
    const chart = await api().get(`/api/patients/${pid}/chart`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(chart.body.records.filter((x: { tooth: number }) => x.tooth === 36).map((x: { kind: string }) => x.kind)).toEqual(['PLAN']);
    expect(chart.body.examinations).toHaveLength(1);
    const t36 = await api().get(`/api/patients/${pid}/teeth/36`).set('Authorization', `Bearer ${tA}`).expect(200);
    expect(t36.body).toHaveLength(2);
    expect(t36.body.find((x: { id: string }) => x.id === cariesId).closedAt).not.toBeNull();
    await api().get(`/api/patients/${pid}/teeth/59`).set('Authorization', `Bearer ${tA}`).expect(400);
  });

  it('görüntü: imzası resim olmayan dosya reddedilir; asistan yükler, dişe göre süzülür, dosya yetkiyle okunur', async () => {
    const fake = await api()
      .post(`/api/patients/${pid}/images`)
      .set('Authorization', `Bearer ${tA}`)
      .field('kind', 'PERIAPIKAL').field('source', 'MYRAY_X6').field('teeth', '36').field('takenAt', '2026-12-01')
      .attach('file', Buffer.from('bu bir resim değil'), { filename: 'xray.png', contentType: 'image/png' })
      .expect(400);
    expect(fake.body.message).toContain('JPG, PNG');
    const badTooth = await api()
      .post(`/api/patients/${pid}/images`)
      .set('Authorization', `Bearer ${tA}`)
      .field('kind', 'PERIAPIKAL').field('source', 'MYRAY_X6').field('teeth', '36, 99').field('takenAt', '2026-12-01')
      .attach('file', PNG, { filename: 'x.png', contentType: 'image/png' })
      .expect(400);
    expect(badTooth.body.fields[0].field).toBe('teeth');

    const ok = await api()
      .post(`/api/patients/${pid}/images`)
      .set('Authorization', `Bearer ${tA}`)
      .field('kind', 'PERIAPIKAL').field('source', 'MYRAY_X6').field('teeth', '36 37').field('takenAt', '2026-12-01')
      .attach('file', PNG, { filename: 'x.png', contentType: 'application/octet-stream' })
      .expect(201);
    imageId = ok.body.id;
    expect(ok.body).toMatchObject({ teeth: [36, 37], mime: 'image/png', by: 'Asistan D' });
    expect(readdirSync(uploadDir)).toHaveLength(1);

    const for36 = await api().get(`/api/patients/${pid}/images?tooth=36`).set('Authorization', `Bearer ${tH}`).expect(200);
    const for11 = await api().get(`/api/patients/${pid}/images?tooth=11`).set('Authorization', `Bearer ${tH}`).expect(200);
    expect([for36.body.length, for11.body.length]).toEqual([1, 0]);

    await api().get(`/api/images/${imageId}/file`).expect(401);
    const f = await api().get(`/api/images/${imageId}/file`).set('Authorization', `Bearer ${tH}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(f.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(f.body, PNG)).toBe(0);
    const logs = await db.select().from(accessLogs).where(eq(accessLogs.patientId, pid));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['goruntu:yukle', 'goruntu:ac', 'muayene:olustur', 'dis:kayit-kapat']));
  });
});
