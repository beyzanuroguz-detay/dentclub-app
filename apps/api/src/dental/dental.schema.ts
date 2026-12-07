import { IMAGE_KINDS, IMAGE_SOURCES, isValidTooth, MATERIAL_STATUSES, SURFACE_STATUSES, TOOTH_STATUSES, TOOTH_SURFACES } from '@dentclub/shared';
import { z } from 'zod';

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const tooth = z.number().int().refine(isValidTooth, 'Geçersiz FDI diş numarası (kalıcı 11–48, süt 51–85)');
const opt = z.string().trim().max(500).nullish().transform((v) => (v ? v : null));

export const toothRecordSchema = z
  .object({
    tooth,
    kind: z.enum(['MEVCUT', 'PLAN']),
    status: z.enum(keys(TOOTH_STATUSES)),
    surfaces: z.array(z.enum(keys(TOOTH_SURFACES))).default([]).transform((a) => [...new Set(a)]),
    material: opt,
    note: opt,
  })
  .transform((r) => ({
    ...r,
    // Yüzey ve malzeme yalnız anlamlı olduğu durumlarda saklanır
    surfaces: SURFACE_STATUSES.includes(r.status) ? r.surfaces : [],
    material: MATERIAL_STATUSES.includes(r.status) ? r.material : null,
  }));
export type ToothRecordParsed = z.infer<typeof toothRecordSchema>;

export const examinationSchema = z.object({
  complaint: z.string().trim().min(2, 'Hastanın şikayeti yazılmalı').max(2000),
  findings: z.string().trim().min(2, 'Muayene bulgusu yazılmalı').max(4000),
  note: opt,
  records: z.array(toothRecordSchema).max(200).default([]),
});
export type ExaminationParsed = z.infer<typeof examinationSchema>;

/** Çok parçalı formdan gelen alanlar metin olarak gelir. */
export const imageMetaSchema = z.object({
  kind: z.enum(keys(IMAGE_KINDS), { message: 'Görüntü türü seçilmeli' }),
  source: z.enum(keys(IMAGE_SOURCES), { message: 'Kaynak seçilmeli' }),
  teeth: z
    .string()
    .default('')
    .transform((s) => [...new Set(s.split(/[\s,;]+/).filter(Boolean).map(Number))])
    .refine((a) => a.every((n) => Number.isInteger(n) && isValidTooth(n)), 'Diş numaraları FDI olmalı (ör. 36, 46)'),
  takenAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Çekim tarihi gerekli')
    .refine((d) => new Date(d) <= new Date(), 'Çekim tarihi ileri bir tarih olamaz'),
  note: opt,
});
export type ImageMetaParsed = z.infer<typeof imageMetaSchema>;
