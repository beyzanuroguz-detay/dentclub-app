import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { Database, DB } from '../src/db/db.module';
import { patients, payments, users } from '../src/db/schema';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const future = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);

describe('sadakat ve periodontal (DENT-24)', () => {
  let app: INestApplication;
  let db: Database;
  const t: Record<string, string> = {};
  const ids: string[] = [];
  let pid: string;
  const api = () => request(app.getHttpServer());
  const as = (k: string) => ({ Authorization: `Bearer ${t[k]}` });

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    db = app.get(DB);
    const h = await hashPassword(pw);
    for (const [k, role] of Object.entries({ h: 'HEKIM', a: 'ASISTAN' } as const)) {
      const [u] = await db.insert(users).values({ fullName: `S ${k} ${stamp}`, email: `s${k}-${stamp}@test.local`, passwordHash: h, role }).returning();
      ids.push(u.id);
      t[k] = (await api().post('/api/auth/login').send({ email: `s${k}-${stamp}@test.local`, password: pw })).body.token;
    }
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Sadakat', lastName: `S${stamp}`, phone: '5330002424', source: 'KAPIDAN' }).returning();
    await db.insert(payments).values([
      { patientId: pid, amountKurus: 3_000_000, method: 'NAKIT', paidAt: '2026-01-10', createdById: ids[1] },
      { patientId: pid, amountKurus: 500_000, method: 'NAKIT', refund: true, paidAt: '2026-01-11', createdById: ids[1] },
    ]);
  });
  afterAll(() => app.close());

  it('periodontal: hekim kaydeder, asistan göremez yazamaz ama okur, özet hesaplanır', async () => {
    const body = { note: 'İlk ölçüm', teeth: { '16': { mobility: 1, furcation: 2, sites: { MB: { pd: 6, rec: 1, bop: true } } }, '11': { sites: { B: { pd: 2 } } } } };
    expect((await api().post(`/api/patients/${pid}/perio`).set(as('a')).send(body)).status).toBe(403);
    expect((await api().post(`/api/patients/${pid}/perio`).set(as('h')).send({ teeth: { '19': {} } })).status).toBe(400);
    const r = await api().post(`/api/patients/${pid}/perio`).set(as('h')).send(body);
    expect(r.status).toBe(201);
    expect(r.body.summary).toMatchObject({ measuredSites: 2, meanPd: 4, bopPct: 50, sites6: 1, maxCal: 7, stage: 'EVRE_3' });
    const l = await api().get(`/api/patients/${pid}/perio`).set(as('a'));
    expect(l.body).toHaveLength(1);
    expect(l.body[0].teeth['16'].sites.MB).toMatchObject({ pd: 6, bop: true, plaque: false });
  });

  it('sadakat: tahsilattan puan, elle puan, puanlı teklif kullanımı', async () => {
    let v = (await api().get(`/api/patients/${pid}/loyalty`).set(as('h'))).body;
    expect(v).toMatchObject({ earnedFromPayments: 250, balance: 250, tier: 'GUMUS' });
    expect(v.suggestions.some((s: { points: number | null }) => s.points === 200)).toBe(true);
    expect((await api().post(`/api/patients/${pid}/loyalty/moves`).set(as('h')).send({ points: 10, reason: 'Tavsiye' })).status).toBe(403);
    expect((await api().post(`/api/patients/${pid}/loyalty/moves`).set(as('a')).send({ points: -300, reason: 'Harcama' })).status).toBe(400);
    v = (await api().post(`/api/patients/${pid}/loyalty/moves`).set(as('a')).send({ points: 50, reason: 'Tavsiye bonusu' })).body;
    expect(v.balance).toBe(300);
    v = (await api().post(`/api/patients/${pid}/loyalty/offers`).set(as('a')).send({ title: '200 puan', discountKurus: 20_000, points: 200, validUntil: future })).body;
    const id = v.offers[0].id;
    v = (await api().post(`/api/loyalty-offers/${id}/close`).set(as('a')).send({ status: 'KULLANILDI' })).body;
    expect(v.balance).toBe(100);
    expect(v.offers[0].status).toBe('KULLANILDI');
    expect((await api().post(`/api/loyalty-offers/${id}/close`).set(as('a')).send({ status: 'IPTAL' })).status).toBe(409);
    expect((await api().post(`/api/patients/${pid}/loyalty/offers`).set(as('a')).send({ title: 'Eski', validUntil: '2020-01-01' })).status).toBe(400);
  });
});
