import { isValidTooth, REJECT_REASONS } from '@dentclub/shared';
import { z } from 'zod';

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const opt = z.string().trim().max(500).nullish().transform((v) => (v ? v : null));

export const priceItemSchema = z.object({
  name: z.string().trim().min(2, 'İşlem adı gerekli').max(120),
  category: z.string().trim().min(2, 'Kategori gerekli').max(60),
  priceKurus: z.number().int().min(0, 'Fiyat negatif olamaz').max(100_000_000),
  perTooth: z.boolean(),
  active: z.boolean().default(true),
});
export type PriceItemParsed = z.infer<typeof priceItemSchema>;

const itemSchema = z.object({
  tooth: z.number().int().refine(isValidTooth, 'Geçersiz FDI diş numarası').nullish().transform((v) => v ?? null),
  priceItemId: z.uuid('Fiyat listesinden işlem seçilmeli'),
  qty: z.number().int().min(1).max(32).default(1),
  stage: z.number().int().min(1).max(9).default(1),
  sessions: z.number().int().min(1).max(20).default(1),
  note: opt,
  unitKurus: z.number().int().min(0).max(100_000_000).optional(),
});

export const planSchema = z
  .object({
    title: z.string().trim().min(2, 'Plan başlığı gerekli').max(120),
    doctorId: z.uuid().optional(),
    options: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(3),
          title: z.string().trim().min(2, 'Seçenek adı gerekli').max(80),
          items: z.array(itemSchema).min(1, 'Seçenekte en az bir kalem olmalı').max(100),
        }),
      )
      .min(1, 'En az bir seçenek olmalı')
      .max(4, 'En fazla 4 seçenek'),
    discountType: z.enum(['YOK', 'TUTAR', 'YUZDE']).default('YOK'),
    discountValue: z.number().int().min(0).default(0),
    discountNote: opt,
    examinationId: z.uuid().nullish(),
  })
  .superRefine((p, ctx) => {
    if (p.discountType === 'YUZDE' && p.discountValue > 100) ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Yüzde 100’ü geçemez' });
    const labels = p.options.map((o) => o.label);
    if (new Set(labels).size !== labels.length) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Seçenek harfleri farklı olmalı' });
  });
export type PlanParsed = z.infer<typeof planSchema>;

export const approveSchema = z.object({ optionId: z.uuid('Hastanın seçtiği seçenek belirtilmeli') });
export const rejectSchema = z.object({
  reason: z.enum(keys(REJECT_REASONS), { message: 'Ret nedeni seçilmeli' }),
  note: opt,
});
export type RejectParsed = z.infer<typeof rejectSchema>;
