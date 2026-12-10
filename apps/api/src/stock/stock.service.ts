import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  addMonths,
  DEVICE_WARN_DAYS,
  dueState,
  EXPIRY_WARN_DAYS,
  IMAGE_MIME,
  isLowStock,
  normCode,
  suggestedOrder,
  type AutoclaveCycleView,
  type CycleResult,
  type DeviceEventType,
  type DeviceView,
  type DueState,
  type NotificationKind,
  type StockItemView,
  type StockKind,
  type StockLotOption,
  type StockLotView,
  type StockMoveQuery,
  type StockMoveType,
  type StockMoveView,
  type StockOverview,
} from '@dentclub/shared';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { clinicToday } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { autoclaveCycles, deviceEvents, devices, patients, stockItems, stockLots, stockMoves, users } from '../db/schema';
import { sniffImage, type UploadedFileLike } from '../dental/images.service';
import { NotificationsService } from '../mobile/notifications.service';
import type { CycleParsed, DeviceEventParsed, DeviceParsed, StockAdjustParsed, StockItemParsed, StockReceiveParsed } from './stock.schema';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const worst = (a: DueState | null, b: DueState | null): DueState | null => {
  const rank = { GECTI: 3, YAKIN: 2, OK: 1 };
  return (a ? rank[a] : 0) >= (b ? rank[b] : 0) ? a : b;
};

/** Seans kalemi için çözülen lot. */
export interface SessionLotUse { index: number; lotId: string; itemId: string; material: string; lot: string }

@Injectable()
export class StockService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StockService.name);
  private timer: NodeJS.Timeout | null = null;
  /** Fiş fotoğrafları görüntülerle aynı klasörde, otoklav- önekiyle. */
  readonly dir = resolve(process.env.UPLOAD_DIR ?? 'uploads');

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
    private readonly notifications: NotificationsService,
  ) {}

  async onModuleInit() {
    await mkdir(this.dir, { recursive: true });
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) return;
    const run = () => this.runAlerts().catch((e) => this.logger.warn(`Stok/cihaz kontrolü: ${(e as Error).message}`));
    setTimeout(run, 20_000);
    this.timer = setInterval(run, 60 * 60 * 1000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ── Z-01 Malzemeler ──
  async items(all = false): Promise<StockItemView[]> {
    return this.itemViews(all ? undefined : eq(stockItems.active, true));
  }

  async saveItem(input: StockItemParsed, user: AuthUser, id?: string): Promise<StockItemView> {
    const [dupe] = await this.db.select({ id: stockItems.id }).from(stockItems).where(eq(stockItems.name, input.name));
    if (dupe && dupe.id !== id) throw new ConflictException('Bu adla bir malzeme var.');
    if (id) {
      const [old] = await this.db.select({ trackLots: stockItems.trackLots }).from(stockItems).where(eq(stockItems.id, id));
      if (!old) throw new NotFoundException('Malzeme bulunamadı.');
      if (old.trackLots !== input.trackLots && (await this.qtyOf(id)) > 0) throw new ConflictException('Stokta ürün varken lot takibi değiştirilemez.');
    }
    const [r] = id
      ? await this.db.update(stockItems).set(input).where(eq(stockItems.id, id)).returning({ id: stockItems.id })
      : await this.db.insert(stockItems).values(input).returning({ id: stockItems.id });
    await this.accessLog.log({ userId: user.id, action: id ? 'stok:guncelle' : 'stok:olustur', detail: input.name });
    return this.item(r.id);
  }

  /** Z-02 Mal kabul: lot izlenen malzemede lot/seri ve SKT zorunlu; seri no tekil (adet 1). */
  async receive(itemId: string, input: StockReceiveParsed, user: AuthUser): Promise<StockItemView> {
    const it = await this.itemRow(itemId);
    const today = clinicToday();
    if (it.trackLots) {
      if (!input.lotNo && !input.serialNo) throw new BadRequestException('Lot ya da seri numarası gerekli.');
      if (!input.expiryDate) throw new BadRequestException('Son kullanma tarihi gerekli.');
      if (input.serialNo && input.qty !== 1) throw new BadRequestException('Seri numaralı üründe adet 1 olmalı.');
    }
    if (input.expiryDate && input.expiryDate < today) throw new BadRequestException('Son kullanma tarihi geçmiş ürün stoğa alınamaz.');
    if (input.serialNo) {
      const [d] = await this.db.select({ id: stockLots.id }).from(stockLots).where(and(eq(stockLots.itemId, itemId), eq(stockLots.serialNo, input.serialNo)));
      if (d) throw new ConflictException('Bu seri numarası zaten kayıtlı.');
    }
    await this.db.transaction(async (tx) => {
      let lotId: string;
      // Aynı lot (ya da lot izlenmeyen malzemenin genel lotu) varsa üstüne eklenir
      const same = input.serialNo
        ? undefined
        : (await tx.select({ id: stockLots.id }).from(stockLots).where(and(
            eq(stockLots.itemId, itemId),
            input.lotNo ? eq(stockLots.lotNo, input.lotNo) : isNull(stockLots.lotNo),
            isNull(stockLots.serialNo),
            input.expiryDate ? eq(stockLots.expiryDate, input.expiryDate) : isNull(stockLots.expiryDate),
          )))[0];
      if (same) {
        lotId = same.id;
        await tx.update(stockLots).set({ qty: sql`${stockLots.qty} + ${input.qty}`, ...(input.barcode ? { barcode: input.barcode } : {}) }).where(eq(stockLots.id, lotId));
      } else {
        const [l] = await tx.insert(stockLots).values({ itemId, lotNo: input.lotNo, serialNo: input.serialNo, barcode: input.barcode, expiryDate: input.expiryDate, qty: input.qty, receivedAt: today }).returning({ id: stockLots.id });
        lotId = l.id;
      }
      await tx.insert(stockMoves).values({ itemId, lotId, type: 'GIRIS', qty: input.qty, note: input.note, userId: user.id });
      await tx.update(stockItems).set({ orderedAt: null }).where(eq(stockItems.id, itemId));
    });
    await this.refreshLow(itemId);
    await this.accessLog.log({ userId: user.id, action: 'stok:giris', detail: `${it.name} +${input.qty}` });
    return this.item(itemId);
  }

  /** Sayım farkı ya da imha. Lot izlenen malzemede lot seçilmeli. */
  async adjust(itemId: string, input: StockAdjustParsed, user: AuthUser): Promise<StockItemView> {
    const it = await this.itemRow(itemId);
    if (input.type === 'IMHA' && input.delta > 0) throw new BadRequestException('İmhada adet düşülür.');
    let lotId = input.lotId;
    if (!lotId) {
      if (it.trackLots) throw new BadRequestException('Lot seçilmeli.');
      const [g] = await this.db.select({ id: stockLots.id }).from(stockLots).where(and(eq(stockLots.itemId, itemId), isNull(stockLots.lotNo), isNull(stockLots.serialNo))).orderBy(desc(stockLots.qty)).limit(1);
      lotId = g?.id ?? (await this.db.insert(stockLots).values({ itemId, qty: 0, receivedAt: clinicToday() }).returning({ id: stockLots.id }))[0].id;
    }
    await this.db.transaction(async (tx) => {
      const r = await tx.update(stockLots).set({ qty: sql`${stockLots.qty} + ${input.delta}` })
        .where(and(eq(stockLots.id, lotId), eq(stockLots.itemId, itemId), gte(stockLots.qty, -input.delta))).returning({ id: stockLots.id });
      if (!r.length) throw new ConflictException('Stok eksiye düşemez ya da lot bu malzemeye ait değil.');
      await tx.insert(stockMoves).values({ itemId, lotId, type: input.type, qty: input.delta, note: input.note, userId: user.id });
    });
    await this.refreshLow(itemId);
    await this.accessLog.log({ userId: user.id, action: 'stok:duzelt', detail: `${it.name} ${input.delta > 0 ? '+' : ''}${input.delta} · ${input.note}` });
    return this.item(itemId);
  }

  async toggleOrdered(itemId: string, user: AuthUser): Promise<StockItemView> {
    const it = await this.itemRow(itemId);
    await this.db.update(stockItems).set({ orderedAt: it.orderedAt ? null : new Date() }).where(eq(stockItems.id, itemId));
    await this.accessLog.log({ userId: user.id, action: 'stok:siparis', detail: `${it.name} ${it.orderedAt ? 'geri alındı' : 'verildi'}` });
    return this.item(itemId);
  }

  /** Z-03 Sipariş listesi: minimum seviyede ya da altındaki aktif malzemeler, önerilen adetle. */
  async orderList(): Promise<(StockItemView & { suggested: number })[]> {
    return (await this.items()).filter((i) => i.low).map((i) => ({ ...i, suggested: suggestedOrder(i.qty, i.minQty) }));
  }

  /** Hareketler ve ÜTS izleme: lot/seri/barkodla arayınca hangi hastaya kullanıldığı görünür. */
  async moves(q: StockMoveQuery, user: AuthUser): Promise<StockMoveView[]> {
    const code = normCode(q.code);
    const codeWhere = code
      ? or(...[stockLots.lotNo, stockLots.serialNo, stockLots.barcode].map((c) => sql`upper(regexp_replace(${c}, '\\s', '', 'g')) = ${code}`), sql`upper(${stockItems.utsCode}) = ${code}`)
      : undefined;
    const rows = await this.db
      .select({ m: stockMoves, name: stockItems.name, unit: stockItems.unit, l: stockLots, by: users.fullName, f: patients.firstName, ln: patients.lastName })
      .from(stockMoves)
      .innerJoin(stockItems, eq(stockItems.id, stockMoves.itemId))
      .innerJoin(users, eq(users.id, stockMoves.userId))
      .leftJoin(stockLots, eq(stockLots.id, stockMoves.lotId))
      .leftJoin(patients, eq(patients.id, stockMoves.patientId))
      .where(and(q.itemId ? eq(stockMoves.itemId, q.itemId) : undefined, codeWhere))
      .orderBy(desc(stockMoves.at))
      .limit(300);
    if (code) await this.accessLog.log({ userId: user.id, action: 'stok:izle', detail: q.code });
    return rows.map(({ m, name, unit, l, by, f, ln }) => ({
      id: m.id, at: m.at.toISOString(), type: m.type as StockMoveType, qty: m.qty, item: { id: m.itemId, name, unit },
      lot: l ? { id: l.id, lotNo: l.lotNo, serialNo: l.serialNo, barcode: l.barcode } : null,
      patient: m.patientId ? { id: m.patientId, name: `${f} ${ln}` } : null, note: m.note, by,
    }));
  }

  async lotOptions(): Promise<StockLotOption[]> {
    const today = clinicToday();
    const rows = await this.db
      .select({ l: stockLots, name: stockItems.name, brand: stockItems.brand, kind: stockItems.kind })
      .from(stockLots)
      .innerJoin(stockItems, eq(stockItems.id, stockLots.itemId))
      .where(and(eq(stockItems.active, true), eq(stockItems.trackLots, true), gt(stockLots.qty, 0), or(isNull(stockLots.expiryDate), gte(stockLots.expiryDate, today))))
      .orderBy(asc(stockItems.name), asc(stockLots.expiryDate));
    return rows.map(({ l, name, brand, kind }) => ({ ...this.lotView(l, today), itemName: name, brand, kind: kind as StockKind }));
  }

  async overview(): Promise<StockOverview> {
    const today = clinicToday();
    const items = await this.items();
    const lots = items.flatMap((i) => i.lots);
    const devs = await this.devices();
    const [failed] = await this.db.select({ n: sql<number>`count(*)::int` }).from(autoclaveCycles)
      .where(and(eq(autoclaveCycles.result, 'BASARISIZ'), gte(autoclaveCycles.date, addMonths(today, -1))));
    return {
      low: items.filter((i) => i.low).length,
      expiring: lots.filter((l) => l.expiry === 'YAKIN').length,
      expired: lots.filter((l) => l.expiry === 'GECTI').length,
      devicesDue: devs.filter((d) => d.active && (d.calibration !== 'OK' && d.calibration !== null || d.maintenance !== 'OK' && d.maintenance !== null)).length,
      failedCycles: failed.n,
    };
  }

  // ── Seans entegrasyonu ──
  /**
   * Seans kalemlerindeki stockLotId ya da okutulan seri/lot/barkodla stoktaki lotu bulur.
   * Seçilen lot yoksa, SKT'si geçmişse ya da stokta kalmamışsa seans kaydedilmez.
   */
  async resolveSessionLots(items: { stockLotId?: string | null; lot?: string | null }[]): Promise<SessionLotUse[]> {
    const today = clinicToday();
    const out: SessionLotUse[] = [];
    const ids = items.map((i) => i.stockLotId).filter((x): x is string => !!x);
    const codes = items.filter((i) => !i.stockLotId && normCode(i.lot)).map((i) => normCode(i.lot));
    if (!ids.length && !codes.length) return out;
    const rows = await this.db
      .select({ l: stockLots, name: stockItems.name, brand: stockItems.brand })
      .from(stockLots)
      .innerJoin(stockItems, eq(stockItems.id, stockLots.itemId))
      .where(or(
        ids.length ? inArray(stockLots.id, ids) : undefined,
        codes.length ? and(eq(stockItems.trackLots, true), gt(stockLots.qty, 0)) : undefined,
      ));
    const need = new Map<string, number>();
    items.forEach((i, index) => {
      let r = i.stockLotId ? rows.find((x) => x.l.id === i.stockLotId) : undefined;
      if (i.stockLotId && !r) throw new BadRequestException('Seçilen stok lotu bulunamadı.');
      if (!r && normCode(i.lot)) {
        const c = normCode(i.lot);
        const hits = rows.filter((x) => x.l.qty > 0 && [x.l.serialNo, x.l.barcode, x.l.lotNo].some((v) => v && normCode(v) === c));
        if (hits.length === 1) r = hits[0];
      }
      if (!r) return;
      if (r.l.expiryDate && r.l.expiryDate < today) throw new BadRequestException(`${r.name} (${r.l.serialNo ?? r.l.lotNo}) son kullanma tarihi geçmiş.`);
      need.set(r.l.id, (need.get(r.l.id) ?? 0) + 1);
      if (need.get(r.l.id)! > r.l.qty) throw new ConflictException(`${r.name} stokta yok.`);
      out.push({ index, lotId: r.l.id, itemId: r.l.itemId, material: [r.name, r.brand].filter(Boolean).join(' · '), lot: r.l.serialNo ?? r.l.lotNo ?? r.l.barcode ?? '' });
    });
    return out;
  }

  /** Seans kaydıyla aynı işlemde stoktan 1 adet düşer, hareketi hastaya bağlar. */
  async useInSession(tx: Tx, uses: (SessionLotUse & { sessionItemId: string })[], patientId: string, userId: string) {
    for (const u of uses) {
      const r = await tx.update(stockLots).set({ qty: sql`${stockLots.qty} - 1` }).where(and(eq(stockLots.id, u.lotId), gt(stockLots.qty, 0))).returning({ id: stockLots.id });
      if (!r.length) throw new ConflictException(`${u.material} stokta yok.`);
      await tx.insert(stockMoves).values({ itemId: u.itemId, lotId: u.lotId, type: 'KULLANIM', qty: -1, patientId, sessionItemId: u.sessionItemId, userId });
    }
  }

  async afterSession(itemIds: string[]) {
    for (const id of new Set(itemIds)) await this.refreshLow(id);
  }

  // ── Z-04 Cihazlar ──
  async devices(): Promise<DeviceView[]> {
    const today = clinicToday();
    const rows = await this.db.select().from(devices).orderBy(desc(devices.active), asc(devices.name));
    const ev = rows.length
      ? await this.db.select({ e: deviceEvents, by: users.fullName }).from(deviceEvents).innerJoin(users, eq(users.id, deviceEvents.userId))
          .where(inArray(deviceEvents.deviceId, rows.map((r) => r.id))).orderBy(desc(deviceEvents.date), desc(deviceEvents.createdAt))
      : [];
    return rows.map((d) => ({
      id: d.id, name: d.name, kind: d.kind, serialNo: d.serialNo, isAutoclave: d.isAutoclave,
      calibrationMonths: d.calibrationMonths, lastCalibration: d.lastCalibration, nextCalibration: d.nextCalibration,
      maintenanceMonths: d.maintenanceMonths, lastMaintenance: d.lastMaintenance, nextMaintenance: d.nextMaintenance,
      calibration: dueState(d.nextCalibration, today, DEVICE_WARN_DAYS), maintenance: dueState(d.nextMaintenance, today, DEVICE_WARN_DAYS),
      note: d.note, active: d.active,
      events: ev.filter((x) => x.e.deviceId === d.id).slice(0, 20).map(({ e, by }) => ({ id: e.id, type: e.type as DeviceEventType, date: e.date, note: e.note, by })),
    }));
  }

  async saveDevice(input: DeviceParsed, user: AuthUser, id?: string): Promise<DeviceView> {
    const [dupe] = await this.db.select({ id: devices.id }).from(devices).where(eq(devices.name, input.name));
    if (dupe && dupe.id !== id) throw new ConflictException('Bu adla bir cihaz var.');
    const [r] = id
      ? await this.db.update(devices).set(input).where(eq(devices.id, id)).returning({ id: devices.id })
      : await this.db.insert(devices).values(input).returning({ id: devices.id });
    if (!r) throw new NotFoundException('Cihaz bulunamadı.');
    await this.accessLog.log({ userId: user.id, action: id ? 'cihaz:guncelle' : 'cihaz:olustur', detail: input.name });
    return (await this.devices()).find((d) => d.id === r.id)!;
  }

  /** Kalibrasyon/bakım yapıldı: son tarih güncellenir, sonraki tarih periyottan hesaplanır. */
  async deviceEvent(id: string, input: DeviceEventParsed, user: AuthUser): Promise<DeviceView> {
    const [d] = await this.db.select().from(devices).where(eq(devices.id, id));
    if (!d) throw new NotFoundException('Cihaz bulunamadı.');
    if (input.date > clinicToday()) throw new BadRequestException('İleri tarihli kayıt girilemez.');
    const cal = input.type === 'KALIBRASYON';
    const months = cal ? d.calibrationMonths : d.maintenanceMonths;
    const last = cal ? d.lastCalibration : d.lastMaintenance;
    const patch: Partial<typeof devices.$inferInsert> = {};
    if (!last || input.date >= last) {
      if (cal) Object.assign(patch, { lastCalibration: input.date, nextCalibration: months ? addMonths(input.date, months) : d.nextCalibration });
      else Object.assign(patch, { lastMaintenance: input.date, nextMaintenance: months ? addMonths(input.date, months) : d.nextMaintenance });
    }
    await this.db.transaction(async (tx) => {
      await tx.insert(deviceEvents).values({ deviceId: id, type: input.type, date: input.date, note: input.note, userId: user.id });
      if (Object.keys(patch).length) await tx.update(devices).set(patch).where(eq(devices.id, id));
    });
    await this.accessLog.log({ userId: user.id, action: 'cihaz:kayit', detail: `${d.name} · ${input.type} ${input.date}` });
    return (await this.devices()).find((x) => x.id === id)!;
  }

  // ── Z-05 Otoklav çevrimleri ──
  async cycles(q: { from?: string; to?: string }): Promise<AutoclaveCycleView[]> {
    const rows = await this.db
      .select({ c: autoclaveCycles, dev: devices.name, by: users.fullName })
      .from(autoclaveCycles)
      .innerJoin(devices, eq(devices.id, autoclaveCycles.deviceId))
      .innerJoin(users, eq(users.id, autoclaveCycles.createdById))
      .where(and(q.from ? gte(autoclaveCycles.date, q.from) : undefined, q.to ? lte(autoclaveCycles.date, q.to) : undefined))
      .orderBy(desc(autoclaveCycles.date), desc(autoclaveCycles.createdAt))
      .limit(500);
    return rows.map(({ c, dev, by }) => this.cycleView(c, dev, by));
  }

  async createCycle(input: CycleParsed, file: UploadedFileLike | undefined, user: AuthUser): Promise<AutoclaveCycleView> {
    const [d] = await this.db.select().from(devices).where(and(eq(devices.id, input.deviceId), eq(devices.active, true)));
    if (!d || !d.isAutoclave) throw new BadRequestException('Otoklav geçerli değil.');
    if (input.date > clinicToday()) throw new BadRequestException('İleri tarihli çevrim girilemez.');
    const [dupe] = await this.db.select({ id: autoclaveCycles.id }).from(autoclaveCycles).where(and(eq(autoclaveCycles.deviceId, d.id), eq(autoclaveCycles.cycleNo, input.cycleNo)));
    if (dupe) throw new ConflictException('Bu çevrim numarası zaten kayıtlı.');
    let receipt: { receiptKey: string; receiptMime: string; receiptBytes: number } | null = null;
    if (file) {
      const mime = sniffImage(file.buffer);
      if (!mime || !(IMAGE_MIME as readonly string[]).includes(mime)) throw new BadRequestException('Fiş fotoğrafı JPEG, PNG ya da WebP olmalı.');
      const key = `otoklav-${randomUUID()}.${EXT[mime]}`;
      await writeFile(join(this.dir, key), file.buffer, { flag: 'wx' });
      receipt = { receiptKey: key, receiptMime: mime, receiptBytes: file.size };
    }
    const [c] = await this.db.insert(autoclaveCycles).values({ ...input, ...receipt, createdById: user.id }).returning();
    await this.accessLog.log({ userId: user.id, action: 'otoklav:olustur', detail: `${d.name} #${input.cycleNo} ${input.result}` });
    if (input.result === 'BASARISIZ') {
      for (const u of await this.alertUsers()) {
        await this.notifications.notify(u, { kind: 'OTOKLAV_HATA', title: 'Otoklav çevrimi başarısız', body: `${d.name} · çevrim #${input.cycleNo}${input.sets ? ` · ${input.sets}` : ''}`, link: 'stok' });
      }
    }
    return this.cycleView(c, d.name, user.fullName ?? '');
  }

  async receipt(id: string) {
    const [c] = await this.db.select().from(autoclaveCycles).where(eq(autoclaveCycles.id, id));
    if (!c?.receiptKey) throw new NotFoundException('Fiş fotoğrafı yok.');
    return { stream: createReadStream(join(this.dir, c.receiptKey)), mime: c.receiptMime!, bytes: c.receiptBytes! };
  }

  // ── Bildirimler (saatlik): minimum seviye, SKT, kalibrasyon/bakım; yönetici + asistanlara bir kez ──
  async runAlerts(today = clinicToday()): Promise<{ low: number; expiry: number; devices: number }> {
    const to = await this.alertUsers();
    const notify = async (kind: NotificationKind, title: string, body: string) => {
      for (const u of to) await this.notifications.notify(u, { kind, title, body, link: 'stok' });
    };
    const items = await this.itemViews(eq(stockItems.active, true));
    const lowRows = await this.db.select({ id: stockItems.id }).from(stockItems).where(isNull(stockItems.lowNotifiedAt));
    const pending = new Set(lowRows.map((r) => r.id));
    let low = 0;
    for (const i of items.filter((x) => x.low && pending.has(x.id))) {
      await notify('STOK_AZ', 'Stok minimum seviyede', `${i.name}: ${i.qty} ${i.unit} kaldı (minimum ${i.minQty})`);
      await this.db.update(stockItems).set({ lowNotifiedAt: new Date() }).where(eq(stockItems.id, i.id));
      low++;
    }
    const lots = await this.db
      .select({ l: stockLots, name: stockItems.name })
      .from(stockLots).innerJoin(stockItems, eq(stockItems.id, stockLots.itemId))
      .where(and(eq(stockItems.active, true), gt(stockLots.qty, 0), isNull(stockLots.expiryNotifiedAt), lte(stockLots.expiryDate, addDays(today, EXPIRY_WARN_DAYS))));
    for (const { l, name } of lots) {
      await notify('SKT_YAKIN', l.expiryDate! < today ? 'Son kullanma tarihi geçti' : 'Son kullanma tarihi yaklaşıyor', `${name} · ${l.serialNo ?? l.lotNo ?? 'lot'} · SKT ${l.expiryDate} · ${l.qty} adet`);
      await this.db.update(stockLots).set({ expiryNotifiedAt: new Date() }).where(eq(stockLots.id, l.id));
    }
    let devs = 0;
    const limit = addDays(today, DEVICE_WARN_DAYS);
    for (const d of await this.db.select().from(devices).where(eq(devices.active, true))) {
      const patch: Partial<typeof devices.$inferInsert> = {};
      if (d.nextCalibration && d.nextCalibration <= limit && d.calNotifiedFor !== d.nextCalibration) {
        await notify('CIHAZ_BAKIM', d.nextCalibration < today ? 'Kalibrasyon tarihi geçti' : 'Kalibrasyon yaklaşıyor', `${d.name} · ${d.nextCalibration}`);
        patch.calNotifiedFor = d.nextCalibration;
      }
      if (d.nextMaintenance && d.nextMaintenance <= limit && d.mntNotifiedFor !== d.nextMaintenance) {
        await notify('CIHAZ_BAKIM', d.nextMaintenance < today ? 'Bakım tarihi geçti' : 'Bakım yaklaşıyor', `${d.name} · ${d.nextMaintenance}`);
        patch.mntNotifiedFor = d.nextMaintenance;
      }
      if (Object.keys(patch).length) {
        await this.db.update(devices).set(patch).where(eq(devices.id, d.id));
        devs++;
      }
    }
    return { low, expiry: lots.length, devices: devs };
  }

  // ── yardımcılar ──
  private async alertUsers(): Promise<string[]> {
    const rows = await this.db.select({ id: users.id }).from(users).where(and(inArray(users.role, ['YONETICI', 'ASISTAN']), eq(users.active, true)));
    return rows.map((r) => r.id);
  }

  private async refreshLow(itemId: string) {
    const it = await this.itemRow(itemId);
    if (it.lowNotifiedAt && !(await this.item(itemId)).low) await this.db.update(stockItems).set({ lowNotifiedAt: null }).where(eq(stockItems.id, itemId));
  }

  private async qtyOf(itemId: string): Promise<number> {
    const [r] = await this.db.select({ n: sql<number>`coalesce(sum(${stockLots.qty}), 0)::int` }).from(stockLots).where(eq(stockLots.itemId, itemId));
    return r.n;
  }

  private async itemRow(id: string) {
    const [it] = await this.db.select().from(stockItems).where(eq(stockItems.id, id));
    if (!it) throw new NotFoundException('Malzeme bulunamadı.');
    return it;
  }

  private async item(id: string): Promise<StockItemView> {
    const [v] = await this.itemViews(eq(stockItems.id, id));
    if (!v) throw new NotFoundException('Malzeme bulunamadı.');
    return v;
  }

  private lotView(l: typeof stockLots.$inferSelect, today: string): StockLotView {
    return { id: l.id, itemId: l.itemId, lotNo: l.lotNo, serialNo: l.serialNo, barcode: l.barcode, expiryDate: l.expiryDate, qty: l.qty, receivedAt: l.receivedAt, expiry: dueState(l.expiryDate, today, EXPIRY_WARN_DAYS) };
  }

  private async itemViews(where: SQL | undefined): Promise<StockItemView[]> {
    const today = clinicToday();
    const rows = await this.db.select().from(stockItems).where(where).orderBy(desc(stockItems.active), asc(stockItems.name));
    const lots = rows.length
      ? await this.db.select().from(stockLots).where(and(inArray(stockLots.itemId, rows.map((r) => r.id)), gt(stockLots.qty, 0))).orderBy(asc(stockLots.expiryDate), asc(stockLots.receivedAt))
      : [];
    return rows.map((r) => {
      const mine = lots.filter((l) => l.itemId === r.id).map((l) => this.lotView(l, today));
      const qty = mine.reduce((n, l) => n + l.qty, 0);
      // SKT'si geçen lot kullanılamaz: minimum seviye kullanılabilir adetle ölçülür
      const usable = mine.filter((l) => l.expiry !== 'GECTI').reduce((n, l) => n + l.qty, 0);
      return {
        id: r.id, name: r.name, kind: r.kind as StockKind, brand: r.brand, unit: r.unit, minQty: r.minQty, utsCode: r.utsCode, trackLots: r.trackLots,
        active: r.active, note: r.note, qty, low: isLowStock(usable, r.minQty), orderedAt: r.orderedAt?.toISOString() ?? null,
        expiry: mine.reduce<DueState | null>((w, l) => worst(w, l.expiry), null), lots: mine,
      };
    });
  }

  private cycleView(c: typeof autoclaveCycles.$inferSelect, device: string, by: string): AutoclaveCycleView {
    return {
      id: c.id, device: { id: c.deviceId, name: device }, date: c.date, cycleNo: c.cycleNo, program: c.program, temperatureC: c.temperatureC, minutes: c.minutes,
      result: c.result as CycleResult, sets: c.sets, note: c.note, hasReceipt: !!c.receiptKey, by, createdAt: c.createdAt.toISOString(),
    };
  }
}

function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
