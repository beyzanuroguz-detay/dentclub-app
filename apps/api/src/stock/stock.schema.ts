import { CYCLE_RESULTS, DEVICE_EVENT_TYPES, STOCK_KINDS } from '@dentclub/shared';
import { z } from 'zod';

const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih gerekli');
const optDay = day.nullish().transform((v) => v ?? null);
const months = z.number().int().min(1).max(120).nullish().transform((v) => v ?? null);
/** Çok parçalı formdan gelen sayı metnini sayıya çevirir. */
const num = (min: number, max: number) =>
  z.preprocess((v) => (v === '' || v == null ? null : typeof v === 'string' ? Number(v) : v), z.number().int().min(min).max(max).nullable());

export const stockItemSchema = z.object({
  name: z.string().trim().min(2, 'Malzeme adı gerekli').max(160),
  kind: z.enum(STOCK_KINDS),
  brand: opt(120),
  unit: z.string().trim().min(1, 'Birim gerekli').max(20),
  minQty: z.number().int().min(0).max(100_000),
  utsCode: opt(60),
  trackLots: z.boolean(),
  active: z.boolean().default(true),
  note: opt(500),
});
export type StockItemParsed = z.infer<typeof stockItemSchema>;

export const stockReceiveSchema = z.object({
  qty: z.number().int().min(1, 'Adet en az 1').max(100_000),
  lotNo: opt(80),
  serialNo: opt(80),
  barcode: opt(120),
  expiryDate: optDay,
  note: opt(500),
});
export type StockReceiveParsed = z.infer<typeof stockReceiveSchema>;

export const stockAdjustSchema = z.object({
  type: z.enum(['SAYIM', 'IMHA']),
  lotId: z.uuid().nullish().transform((v) => v ?? null),
  delta: z.number().int().min(-100_000).max(100_000).refine((v) => v !== 0, 'Adet 0 olamaz'),
  note: z.string().trim().min(2, 'Gerekçe gerekli').max(500),
});
export type StockAdjustParsed = z.infer<typeof stockAdjustSchema>;

export const stockMoveQuerySchema = z.object({ itemId: z.uuid().optional(), code: z.string().trim().max(120).optional() });

export const deviceSchema = z.object({
  name: z.string().trim().min(2, 'Cihaz adı gerekli').max(120),
  kind: opt(80),
  serialNo: opt(80),
  isAutoclave: z.boolean().default(false),
  calibrationMonths: months,
  nextCalibration: optDay,
  maintenanceMonths: months,
  nextMaintenance: optDay,
  note: opt(500),
  active: z.boolean().default(true),
});
export type DeviceParsed = z.infer<typeof deviceSchema>;

export const deviceEventSchema = z.object({ type: z.enum(DEVICE_EVENT_TYPES), date: day, note: opt(500) });
export type DeviceEventParsed = z.infer<typeof deviceEventSchema>;

export const cycleSchema = z.object({
  deviceId: z.uuid('Otoklav seçilmeli'),
  date: day,
  cycleNo: z.string().trim().min(1, 'Çevrim no gerekli').max(40),
  program: opt(80),
  temperatureC: num(50, 200),
  minutes: num(1, 600),
  result: z.enum(CYCLE_RESULTS),
  sets: opt(500),
  note: opt(500),
});
export type CycleParsed = z.infer<typeof cycleSchema>;

export const cycleQuerySchema = z.object({ from: day.optional(), to: day.optional() });
