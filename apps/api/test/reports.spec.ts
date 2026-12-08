import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { accessLogs, users } from '../src/db/schema';
import { periodBuckets } from '../src/reports/reports.service';

const stamp = Date.now();
const people = {
  yonetici: { email: `yon-${stamp}@test.local`, password: 'Yonetici-1', role: 'YONETICI' as const },
  asistan: { email: `asi-${stamp}@test.local`, password: 'Asistan-1', role: 'ASISTAN' as const },
};

describe('rapor özeti', () => {
  let app: INestApplication;
  let db: Database;
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    for (const [k, p] of Object.entries(people)) {
      await db.insert(users).values({ fullName: k, email: p.email, passwordHash: await hashPassword(p.password), role: p.role });
      tokens[k] = (await request(app.getHttpServer()).post('/api/auth/login').send(p)).body.token;
    }
  });

  afterAll(async () => {
    const ids = (await db.select({ id: users.id }).from(users).where(inArray(users.email, Object.values(people).map((p) => p.email)))).map((u) => u.id);
    await db.delete(accessLogs).where(inArray(accessLogs.userId, ids));
    await db.delete(users).where(inArray(users.id, ids));
    await app.close();
  });

  it('dönem dilimleri: hafta 7 gün Pazartesi başlar, çeyrek 13 hafta', () => {
    const w = periodBuckets('week', '2027-01-06');
    expect(w.map((b) => b.start)).toEqual(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']);
    expect(periodBuckets('month', '2027-02-10')).toHaveLength(28);
    const q = periodBuckets('quarter', '2027-01-06');
    expect(q).toHaveLength(13);
    expect(q[12].start).toBe('2027-01-04');
  });

  it('yönetici özet alır', async () => {
    const res = await request(app.getHttpServer()).get('/api/reports/summary?period=week').set('Authorization', `Bearer ${tokens.yonetici}`).expect(200);
    expect(res.body.buckets).toHaveLength(7);
    expect(res.body.noShow).toHaveLength(8);
    expect(res.body).toHaveProperty('previousTotal');
    expect(res.body.buckets.filter((b: { isCurrent: boolean }) => b.isCurrent)).toHaveLength(1);
  });

  it('rapor detayı: Y-01…Y-06 alanları, gün sayısı', async () => {
    const res = await request(app.getHttpServer()).get('/api/reports/detail?from=2026-11-01&to=2026-11-30').set('Authorization', `Bearer ${tokens.yonetici}`).expect(200);
    expect(res.body.daily).toHaveLength(30);
    for (const k of ['doctors', 'sources', 'offers', 'balance', 'noShow', 'ops']) expect(res.body).toHaveProperty(k);
    expect(res.body.daily[0]).not.toHaveProperty('collectedKurus');
    expect(res.body.balance.patients.every((p: { remainingKurus: number }) => p.remainingKurus > 0)).toBe(true);
  });

  it('rapor detayı: geçersiz aralık 400, asistan 403', async () => {
    const h = { Authorization: `Bearer ${tokens.yonetici}` };
    await request(app.getHttpServer()).get('/api/reports/detail?from=2026-12-10&to=2026-12-01').set(h).expect(400);
    await request(app.getHttpServer()).get('/api/reports/detail?from=2025-01-01&to=2026-12-01').set(h).expect(400);
    await request(app.getHttpServer()).get('/api/reports/detail?from=2026-12-01&to=2026-12-02').set('Authorization', `Bearer ${tokens.asistan}`).expect(403);
  });

  it('asistan raporları göremez', async () => {
    await request(app.getHttpServer()).get('/api/reports/summary').set('Authorization', `Bearer ${tokens.asistan}`).expect(403);
  });

  it('geçersiz dönem 400', async () => {
    await request(app.getHttpServer()).get('/api/reports/summary?period=year').set('Authorization', `Bearer ${tokens.yonetici}`).expect(400);
  });

  it('rapor erişimi loglanır', async () => {
    const [u] = await db.select().from(users).where(eq(users.email, people.yonetici.email));
    const logs = await db.select().from(accessLogs).where(eq(accessLogs.userId, u.id));
    expect(logs.some((l) => l.action === 'rapor:ozet')).toBe(true);
  });
});
