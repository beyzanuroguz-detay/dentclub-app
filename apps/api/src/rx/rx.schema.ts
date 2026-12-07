import { z } from 'zod';

const item = z.object({
  name: z.string().trim().min(2, 'İlaç adı gerekli').max(120),
  boxes: z.number().int().min(1, 'En az 1 kutu').max(10, 'En fazla 10 kutu'),
  usage: z.string().trim().min(1, 'Kullanım gerekli').max(40),
  note: z.string().trim().max(120).nullish().transform((v) => v || null),
});
const items = z.array(item).min(1, 'En az bir ilaç yazılmalı').max(10, 'En fazla 10 ilaç');
const diagnosis = z.string().trim().min(2, 'Tanı gerekli').max(200);

export const rxTemplateSchema = z.object({
  name: z.string().trim().min(2, 'Şablon adı gerekli').max(80),
  diagnosis,
  items,
  active: z.boolean().default(true),
});
export type RxTemplateParsed = z.infer<typeof rxTemplateSchema>;

export const prescriptionSchema = z.object({
  diagnosis,
  items,
  overrideReason: z.string().trim().max(500).nullish().transform((v) => v || null),
});
export type PrescriptionParsed = z.infer<typeof prescriptionSchema>;
