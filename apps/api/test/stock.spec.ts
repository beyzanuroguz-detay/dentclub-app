import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/auth/password';
import { clinicToday } from '../src/common/clinic-time';
import { Database, DB } from '../src/db/db.module';
import {
  accessLogs, autoclaveCycles, devices, notifications, patients, priceItems, sessionItems, stockItems, stockLots, stockMoves, treatmentPlans, treatmentSessions, users,
} from '../src/db/schema';
import { seed } from '../src/db/seed';
import { StockService } from '../src/stock/stock.service';

const stamp = Date.now();
const pw = 'Test-sifre-1';
const hekim = { email: `hekim-st-${stamp}@test.local`, password: pw };
const asistan = { email: `asistan-st-${stamp}@test.local`, password: pw };
const day = (n: number) => new Date(Date.parse(`${clinicToday()}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

describe('stok, cihaz ve sterilizasyon (DENT-18)', () => {
  let app: INestApplication;
  let db: Database;
  let tH: string, tA: string, hekimId: string, asistanId: string, pid: string, implantItem: string, sarf: string, itImplant: string, otoklav: string;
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
      { fullName: 'Dt. Stok', email: hekim.email, passwordHash: h, role: 'HEKIM' },
      { fullName: 'Asistan St', email: asistan.email, passwordHash: h, role: 'ASISTAN' },
    ]).returning();
    userIds.push(...u.map((x) => x.id));
    [hekimId, asistanId] = userIds;
    [{ id: pid }] = await db.insert(patients).values({ firstName: 'Stok', lastName: `Hasta${stamp}`, phone: '5330006677', source: 'KAPIDAN' }).returning();
    const [{ id: pi }] = await db.insert(priceItems).values({ name: `İmplant st ${stamp}`, category: 'İmplant', priceKurus: 1, perTooth: true }).returning();
    tH = (await api().post('/api/auth/login').send(hekim)).body.token;
    tA = (await api().post('/api/auth/login').send(asistan)).body.token;
    const plan = (await api().post(`/api/patients/${pid}/plans`).set(as(tH)).send({ title: 'İmplant', options: [{ label: 'A', title: 'İmplant', items: [{ tooth: 36, priceItemId: pi, stage: 1 }] }] }).expect(201)).body;
    await api().post(`/api/plans/${plan.id}/approve`).set(as(tH)).send({ optionId: plan.options[0].id }).expect(201);
    itImplant = plan.options[0].items[0].id;
  });

  afterAll(async () => {
    const items = await db.select({ id: stockItems.id }).from(stockItems).where(like(stockItems.name, `%${stamp}%`));
    if (items.length) await db.delete(stockMoves).where(inArray(stockMoves.itemId, items.map((i) => i.id)));
    const ss = await db.select({ id: treatmentSessions.id }).from(treatmentSessions).where(eq(treatmentSessions.patientId, pid));
    if (ss.length) await db.delete(sessionItems).where(inArray(sessionItems.sessionId, ss.map((s) => s.id)));
    await db.delete(treatmentSessions).where(eq(treatmentSessions.patientId, pid));
    if (items.length) await db.delete(stockItems).where(inArray(stockItems.id, items.map((i) => i.id)));
    const devs = await db.select({ id: devices.id }).from(devices).where(like(devices.name, `%${stamp}%`));
    if (devs.length) {
      await db.delete(autoclaveCycles).where(inArray(autoclaveCycles.deviceId, devs.map((d) => d.id)));
      await db.delete(devices).where(inArray(devices.id, devs.map((d) => d.id)));
    }
    await db.delete(treatmentPlans).where(eq(treatmentPlans.patientId, pid));
    await db.delete(accessLogs).where(eq(accessLogs.patientId, pid));
    await db.delete(patients).where(eq(patients.id, pid));
    await db.delete(priceItems).where(like(priceItems.name, `%${stamp}%`));
    await db.delete(accessLogs).where(inArray(accessLogs.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await app.close();
  });

  it('malzeme kartı açılır; lot izlenen üründe lot/seri ve SKT zorunlu', async () => {
    const r = await api().post('/api/stock/items').set(as(tA)).send({ name: `İmplant 4.1x10 ${stamp}`, kind: 'IMPLANT', brand: 'Örnek', unit: 'adet', minQty: 1, utsCode: `UTS${stamp}`, trackLots: true }).expect(201);
    implantItem = r.body.id;
    expect(r.body).toMatchObject({ qty: 0, low: true, lots: [] });
    await api().post('/api/stock/items').set(as(tA)).send({ name: `İmplant 4.1x10 ${stamp}`, kind: 'IMPLANT', unit: 'adet', minQty: 0, trackLots: true }).expect(409);
    await api().post(`/api/stock/items/${implantItem}/receive`).set(as(tA)).send({ qty: 1, serialNo: 'SN-1' }).expect(400);
    await api().post(`/api/stock/items/${implantItem}/receive`).set(as(tA)).send({ qty: 2, serialNo: 'SN-1', expiryDate: day(400) }).expect(400);
    await api().post(`/api/stock/items/${implantItem}/receive`).set(as(tA)).send({ qty: 1, serialNo: 'SN-1', expiryDate: day(-1) }).expect(400);
    await api().post(`/api/stock/items/${implantItem}/receive`).set(as(tA)).send({ qty: 1, serialNo: `SN-A-${stamp}`, barcode: `BC-A-${stamp}`, lotNo: 'L1', expiryDate: day(400) }).expect(201);
    const ok = await api().post(`/api/stock/items/${implantItem}/receive`).set(as(tA)).send({ qty: 1, serialNo: `SN-B-${stamp}`, lotNo: 'L1', expiryDate: day(30) }).expect(201);
    expect(ok.body).toMatchObject({ qty: 2, low: false, expiry: 'YAKIN' });
    await api().post(`/api/stock/items/${implantItem}/receive`).set(as(tA)).send({ qty: 1, serialNo: `SN-A-${stamp}`, expiryDate: day(400) }).expect(409);
  });

  it('sarf malzeme: sayım ve imha, eksiye düşmez; minimumda sipariş listesine girer', async () => {
    sarf = (await api().post('/api/stock/items').set(as(tA)).send({ name: `Eldiven M ${stamp}`, kind: 'SARF', unit: 'kutu', minQty: 5, trackLots: false }).expect(201)).body.id;
    await api().post(`/api/stock/items/${sarf}/receive`).set(as(tA)).send({ qty: 8 }).expect(201);
    await api().post(`/api/stock/items/${sarf}/receive`).set(as(tA)).send({ qty: 2 }).expect(201);
    let v = (await api().post(`/api/stock/items/${sarf}/adjust`).set(as(tA)).send({ type: 'SAYIM', delta: -6, note: 'Haftalık sayım' }).expect(201)).body;
    expect(v).toMatchObject({ qty: 4, low: true });
    expect(v.lots).toHaveLength(1);
    await api().post(`/api/stock/items/${sarf}/adjust`).set(as(tA)).send({ type: 'IMHA', delta: -9, note: 'Fire' }).expect(409);
    await api().post(`/api/stock/items/${sarf}/adjust`).set(as(tA)).send({ type: 'IMHA', delta: 2, note: 'x1' }).expect(400);
    const orders = (await api().get('/api/stock/orders').set(as(tA)).expect(200)).body;
    expect(orders.find((o: { id: string }) => o.id === sarf)).toMatchObject({ suggested: 6 });
    v = (await api().post(`/api/stock/items/${sarf}/ordered`).set(as(tA)).expect(201)).body;
    expect(v.orderedAt).toBeTruthy();
    v = (await api().post(`/api/stock/items/${sarf}/receive`).set(as(tA)).send({ qty: 10 }).expect(201)).body;
    expect(v).toMatchObject({ qty: 14, low: false, orderedAt: null });
  });

  it('seansta okutulan seri no stoktan düşer, hastaya bağlanır; ÜTS izlemede görünür', async () => {
    const lots = (await api().get('/api/stock/lots').set(as(tA)).expect(200)).body;
    expect(lots.filter((l: { itemId: string }) => l.itemId === implantItem)).toHaveLength(2);
    const s = await api().post(`/api/patients/${pid}/sessions`).set(as(tH))
      .send({ doctorId: hekimId, date: clinicToday(), ackMissingConsent: true, items: [{ planItemId: itImplant, completed: true, lot: ` bc-a-${stamp} ` }] }).expect(201);
    expect(s.body.items[0]).toMatchObject({ lot: `SN-A-${stamp}`, material: `İmplant 4.1x10 ${stamp} · Örnek` });
    expect(s.body.items[0].stockLotId).toBeTruthy();
    const it = (await api().get('/api/stock/items').set(as(tA))).body.find((x: { id: string }) => x.id === implantItem);
    expect(it.qty).toBe(1);
    const trace = (await api().get(`/api/stock/moves?code=SN-A-${stamp}`).set(as(tA)).expect(200)).body;
    expect(trace[0]).toMatchObject({ type: 'KULLANIM', qty: -1, patient: { id: pid } });
    // Aynı seri ikinci kez kullanılamaz (stokta kalmadı)
    await api().post(`/api/patients/${pid}/sessions`).set(as(tH))
      .send({ doctorId: hekimId, date: clinicToday(), ackMissingConsent: true, items: [{ planItemId: itImplant, completed: true, stockLotId: s.body.items[0].stockLotId }] }).expect(409);
  });

  it('SKT geçmiş lot seansta kullanılamaz', async () => {
    const [l] = await db.insert(stockLots).values({ itemId: implantItem, serialNo: `SN-X-${stamp}`, expiryDate: day(-3), qty: 1, receivedAt: day(-100) }).returning();
    await api().post(`/api/patients/${pid}/sessions`).set(as(tH))
      .send({ doctorId: hekimId, date: clinicToday(), ackMissingConsent: true, items: [{ planItemId: itImplant, completed: true, stockLotId: l.id }] }).expect(400);
  });

  it('cihaz: kalibrasyon kaydı sonraki tarihi periyottan hesaplar', async () => {
    const d = (await api().post('/api/devices').set(as(tA)).send({ name: `Röntgen ${stamp}`, calibrationMonths: 12, nextCalibration: day(5), maintenanceMonths: 6 }).expect(201)).body;
    expect(d.calibration).toBe('YAKIN');
    await api().post(`/api/devices/${d.id}/events`).set(as(tA)).send({ type: 'KALIBRASYON', date: day(1) }).expect(400);
    const v = (await api().post(`/api/devices/${d.id}/events`).set(as(tA)).send({ type: 'KALIBRASYON', date: '2026-12-01', note: 'Yıllık' }).expect(201)).body;
    expect(v).toMatchObject({ lastCalibration: '2026-12-01', nextCalibration: '2027-12-01', calibration: 'OK' });
    expect(v.events[0]).toMatchObject({ type: 'KALIBRASYON', by: 'Asistan St' });
  });

  it('otoklav çevrimi fiş fotoğrafıyla kaydedilir; başarısız çevrim bildirilir', async () => {
    otoklav = (await api().post('/api/devices').set(as(tA)).send({ name: `Otoklav ${stamp}`, isAutoclave: true }).expect(201)).body.id;
    const c = await api().post('/api/autoclave').set(as(tA))
      .field('deviceId', otoklav).field('date', clinicToday()).field('cycleNo', '101').field('temperatureC', '134').field('minutes', '18').field('result', 'BASARILI').field('sets', 'Set 1, Set 2')
      .attach('receipt', PNG, 'fis.png').expect(201);
    expect(c.body).toMatchObject({ cycleNo: '101', temperatureC: 134, hasReceipt: true });
    const f = await api().get(`/api/autoclave/${c.body.id}/receipt`).set(as(tA)).expect(200);
    expect(f.headers['content-type']).toContain('image/png');
    await api().post('/api/autoclave').set(as(tA)).field('deviceId', otoklav).field('date', clinicToday()).field('cycleNo', '101').field('result', 'BASARILI').expect(409);
    await api().post('/api/autoclave').set(as(tA)).field('deviceId', otoklav).field('date', clinicToday()).field('cycleNo', '102').field('result', 'BASARISIZ').expect(201);
    const n = await db.select().from(notifications).where(and(eq(notifications.userId, asistanId), eq(notifications.kind, 'OTOKLAV_HATA')));
    expect(n).toHaveLength(1);
    expect((await api().get('/api/stock/overview').set(as(tA))).body.failedCycles).toBeGreaterThanOrEqual(1);
  });

  it('saatlik kontrol: minimum seviye, SKT ve kalibrasyon bildirimi bir kez gider', async () => {
    const svc = app.get(StockService);
    await svc.runAlerts();
    await svc.runAlerts();
    const mine = await db.select().from(notifications).where(eq(notifications.userId, asistanId));
    expect(mine.filter((x) => x.kind === 'STOK_AZ' && x.body.includes(`İmplant 4.1x10 ${stamp}`))).toHaveLength(1);
    expect(mine.filter((x) => x.kind === 'SKT_YAKIN' && x.body.includes(`SN-B-${stamp}`))).toHaveLength(1);
    expect(mine.filter((x) => x.kind === 'CIHAZ_BAKIM' && x.body.includes(`Röntgen ${stamp}`))).toHaveLength(0);
    expect(mine.filter((x) => x.kind === 'STOK_AZ' && x.body.includes(`Eldiven M ${stamp}`))).toHaveLength(0);
    expect(await db.select().from(notifications).where(and(eq(notifications.userId, hekimId), eq(notifications.kind, 'STOK_AZ')))).toHaveLength(0);
  });

  it('hasta rolü stok göremez', async () => {
    await api().get('/api/stock/items').expect(401);
  });
});
