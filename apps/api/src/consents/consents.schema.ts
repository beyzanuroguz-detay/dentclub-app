import { z } from 'zod';

export const templateSchema = z.object({
  kind: z.enum(['GENEL', 'ISLEM']),
  title: z.string().trim().min(3, 'Başlık gerekli').max(120),
  body: z.string().trim().min(20, 'Onam metni gerekli').max(30_000),
  aftercare: z.string().trim().max(10_000).nullish().transform((v) => (v ? v : null)),
  priceItemIds: z.array(z.uuid()).max(50).default([]),
  active: z.boolean().default(true),
});
export type TemplateParsed = z.infer<typeof templateSchema>;

export const consentSchema = z.object({
  templateId: z.uuid('Onam şablonu seçilmeli'),
  planItemIds: z.array(z.uuid()).max(50).default([]),
  signerName: z.string().trim().min(3, 'İmzalayanın adı gerekli').max(120),
  signerRelation: z.enum(['HASTA', 'VELI', 'VASI']),
  signature: z
    .string()
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'İmza gerekli')
    .max(400_000, 'İmza dosyası çok büyük'),
});
export type ConsentParsed = z.infer<typeof consentSchema>;
