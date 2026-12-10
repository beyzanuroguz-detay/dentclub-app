/** Stok, cihaz ve sterilizasyon (DENT-18, analiz formu Modül 13). */

export const STOCK_KINDS = ['SARF', 'IMPLANT', 'GREFT', 'DIGER'] as const;
export type StockKind = (typeof STOCK_KINDS)[number];
export const STOCK_KIND_LABELS: Record<StockKind, string> = { SARF: 'Sarf malzemesi', IMPLANT: 'İmplant', GREFT: 'Greft / membran', DIGER: 'Diğer' };

/** GIRIS: mal kabul · KULLANIM: seansta hastaya · SAYIM: sayım farkı · IMHA: SKT/fire. */
export const STOCK_MOVE_TYPES = ['GIRIS', 'KULLANIM', 'SAYIM', 'IMHA'] as const;
export type StockMoveType = (typeof STOCK_MOVE_TYPES)[number];
export const STOCK_MOVE_LABELS: Record<StockMoveType, string> = { GIRIS: 'Giriş', KULLANIM: 'Seansta kullanım', SAYIM: 'Sayım düzeltmesi', IMHA: 'İmha / fire' };

export const DEVICE_EVENT_TYPES = ['KALIBRASYON', 'BAKIM'] as const;
export type DeviceEventType = (typeof DEVICE_EVENT_TYPES)[number];
export const DEVICE_EVENT_LABELS: Record<DeviceEventType, string> = { KALIBRASYON: 'Kalibrasyon', BAKIM: 'Bakım' };

export const CYCLE_RESULTS = ['BASARILI', 'BASARISIZ'] as const;
export type CycleResult = (typeof CYCLE_RESULTS)[number];

/** SKT bu kadar gün kala "yaklaşıyor" sayılır ve bildirim gider. */
export const EXPIRY_WARN_DAYS = 60;
/** Kalibrasyon/bakım bu kadar gün kala "yaklaşıyor" sayılır ve bildirim gider. */
export const DEVICE_WARN_DAYS = 14;

export type DueState = 'GECTI' | 'YAKIN' | 'OK';
const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Tarihe kalan gün (geçmişse eksi). */
export function daysUntil(date: string, today: string): number {
  return days(today, date);
}

export function dueState(date: string | null, today: string, warnDays: number): DueState | null {
  if (!date) return null;
  const d = daysUntil(date, today);
  return d < 0 ? 'GECTI' : d <= warnDays ? 'YAKIN' : 'OK';
}

/** Son tarih + ay sayısı → sonraki tarih (ay sonu taşmaz: 31 Ocak + 1 ay = 28/29 Şubat). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

/** Minimum seviyede ya da altında mı (minimum 0 ise uyarı yok). */
export function isLowStock(qty: number, minQty: number): boolean {
  return minQty > 0 && qty <= minQty;
}

/** Sipariş önerisi: minimumun iki katına tamamla. */
export function suggestedOrder(qty: number, minQty: number): number {
  return Math.max(minQty * 2 - qty, 1);
}

/** Lot/seri/barkod eşleştirmesi için normalleştirme (boşluk ve büyük-küçük harf farkı yok sayılır). */
export function normCode(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, '').toLocaleUpperCase('tr');
}

export interface StockLotView {
  id: string;
  itemId: string;
  lotNo: string | null;
  serialNo: string | null;
  barcode: string | null;
  expiryDate: string | null;
  qty: number;
  receivedAt: string;
  expiry: DueState | null;
}

export interface StockItemView {
  id: string;
  name: string;
  kind: StockKind;
  brand: string | null;
  unit: string;
  minQty: number;
  /** ÜTS ürün numarası / GTIN */
  utsCode: string | null;
  /** Lot, seri no ve SKT izlenir (implant, greft ve pahalı malzeme) */
  trackLots: boolean;
  active: boolean;
  note: string | null;
  qty: number;
  low: boolean;
  orderedAt: string | null;
  /** En yakın SKT'nin durumu (stoktaki lotlar) */
  expiry: DueState | null;
  lots: StockLotView[];
}

export interface StockItemInput {
  name: string;
  kind: StockKind;
  brand?: string | null;
  unit: string;
  minQty: number;
  utsCode?: string | null;
  trackLots: boolean;
  active?: boolean;
  note?: string | null;
}

export interface StockReceiveInput {
  qty: number;
  lotNo?: string | null;
  serialNo?: string | null;
  barcode?: string | null;
  expiryDate?: string | null;
  note?: string | null;
}

export interface StockAdjustInput {
  type: 'SAYIM' | 'IMHA';
  lotId?: string | null;
  /** Eklenecek (+) ya da düşülecek (−) adet */
  delta: number;
  note: string;
}

export interface StockMoveView {
  id: string;
  at: string;
  type: StockMoveType;
  qty: number;
  item: { id: string; name: string; unit: string };
  lot: { id: string; lotNo: string | null; serialNo: string | null; barcode: string | null } | null;
  patient: { id: string; name: string } | null;
  note: string | null;
  by: string;
}

export interface StockMoveQuery {
  itemId?: string;
  /** Lot, seri no ya da barkod (ÜTS izleme) */
  code?: string;
}

/** Seansta seçilebilecek lot (stokta, SKT'si geçmemiş). */
export interface StockLotOption extends StockLotView {
  itemName: string;
  brand: string | null;
  kind: StockKind;
}

export interface DeviceView {
  id: string;
  name: string;
  kind: string | null;
  serialNo: string | null;
  isAutoclave: boolean;
  calibrationMonths: number | null;
  lastCalibration: string | null;
  nextCalibration: string | null;
  maintenanceMonths: number | null;
  lastMaintenance: string | null;
  nextMaintenance: string | null;
  calibration: DueState | null;
  maintenance: DueState | null;
  note: string | null;
  active: boolean;
  events: { id: string; type: DeviceEventType; date: string; note: string | null; by: string }[];
}

export interface DeviceInput {
  name: string;
  kind?: string | null;
  serialNo?: string | null;
  isAutoclave: boolean;
  calibrationMonths?: number | null;
  nextCalibration?: string | null;
  maintenanceMonths?: number | null;
  nextMaintenance?: string | null;
  note?: string | null;
  active?: boolean;
}

export interface DeviceEventInput {
  type: DeviceEventType;
  date: string;
  note?: string | null;
}

export interface AutoclaveCycleView {
  id: string;
  device: { id: string; name: string };
  date: string;
  cycleNo: string;
  program: string | null;
  temperatureC: number | null;
  minutes: number | null;
  result: CycleResult;
  sets: string | null;
  note: string | null;
  hasReceipt: boolean;
  by: string;
  createdAt: string;
}

export interface AutoclaveCycleInput {
  deviceId: string;
  date: string;
  cycleNo: string;
  program?: string | null;
  temperatureC?: number | null;
  minutes?: number | null;
  result: CycleResult;
  sets?: string | null;
  note?: string | null;
}

/** Stok sayfasının üst özeti. */
export interface StockOverview {
  low: number;
  expiring: number;
  expired: number;
  devicesDue: number;
  failedCycles: number;
}
