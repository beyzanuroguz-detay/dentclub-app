import { LAB_STATUSES } from '@dentclub/shared';
import { z } from 'zod';

const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih gerekli');
const cost = z.number().int().min(0).max(100_000_000).nullish().transform((v) => v ?? null);

export const labSchema = z.object({
  name: z.string().trim().min(2, 'Laboratuvar adı gerekli').max(120),
  phone: opt(30),
  contact: opt(120),
  note: opt(500),
  active: z.boolean().default(true),
});
export type LabParsed = z.infer<typeof labSchema>;

export const labOrderSchema = z.object({
  patientId: z.uuid('Hasta seçilmeli'),
  doctorId: z.uuid('Hekim seçilmeli'),
  labId: z.uuid('Laboratuvar seçilmeli'),
  planItemId: z.uuid().nullish().transform((v) => v ?? null),
  workType: z.string().trim().min(2, 'İşin türü gerekli').max(160),
  teeth: opt(80),
  shade: opt(40),
  note: opt(1000),
  dueDate: day,
  costKurus: cost,
  sendNow: z.boolean().default(false),
});
export type LabOrderParsed = z.infer<typeof labOrderSchema>;

export const labOrderUpdateSchema = z.object({
  labId: z.uuid().optional(),
  dueDate: day.optional(),
  costKurus: cost.optional(),
  shade: opt(40).optional(),
  note: opt(1000).optional(),
});
export type LabOrderUpdateParsed = z.infer<typeof labOrderUpdateSchema>;

export const labStatusSchema = z.object({
  status: z.enum(LAB_STATUSES),
  note: opt(500),
  dueDate: day.nullish().transform((v) => v ?? null),
});
export type LabStatusParsed = z.infer<typeof labStatusSchema>;

export const labQuerySchema = z.object({
  view: z.enum(['acik', 'geciken', 'hepsi']).default('acik'),
  labId: z.uuid().optional(),
  patientId: z.uuid().optional(),
});
