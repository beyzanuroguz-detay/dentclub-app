import { PAYMENT_METHODS, PAYMENT_PLAN_TYPES } from '@dentclub/shared';
import { z } from 'zod';

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih gerekli');
const kurus = z.number({ message: 'Tutar gerekli' }).int().min(0).max(1_000_000_000);
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

export const paymentPlanSchema = z.object({
  type: z.enum(keys(PAYMENT_PLAN_TYPES), { message: 'Ödeme şekli seçilmeli' }),
  downKurus: kurus.default(0),
  installments: z.array(z.object({ dueDate: day, amountKurus: kurus, note: opt(120) })).max(60, 'En fazla 60 taksit'),
  note: opt(500),
});
export type PaymentPlanParsed = z.infer<typeof paymentPlanSchema>;

const allocationRows = z.array(z.object({ planId: z.uuid(), amountKurus: kurus.min(1, 'Tutar sıfırdan büyük olmalı') })).max(30);
export const allocateSchema = z.object({ allocations: allocationRows.min(1, 'En az bir tedavi seçilmeli') });

export const paymentSchema = z
  .object({
    planId: z.uuid().nullish().transform((v) => v ?? null),
    /** undefined: mevcut muayene; null: muayeneye bağlanmaz. */
    examinationId: z.uuid().nullish(),
    allocations: allocationRows.optional(),
    amountKurus: kurus.min(1, 'Tutar sıfırdan büyük olmalı'),
    method: z.enum(keys(PAYMENT_METHODS), { message: 'Ödeme türü seçilmeli' }),
    cardInstallments: z.number().int().min(1).max(18).nullish().transform((v) => v ?? null),
    refund: z.boolean().default(false),
    paidAt: day,
    note: opt(500),
  })
  .transform((v) => ({ ...v, cardInstallments: v.method === 'KART' || v.method === 'MAIL_ORDER' ? (v.cardInstallments ?? 1) : null }));
export type PaymentParsed = z.infer<typeof paymentSchema>;

export const cancelSchema = z.object({ reason: z.string().trim().min(5, 'İptal gerekçesi en az 5 karakter').max(300) });
export const overviewSchema = z.object({ day: day.optional() });
export const cashCloseSchema = z.object({ day, countedKurus: kurus, note: opt(300) });
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Ay YYYY-AA olmalı');
export const earningsQuerySchema = z.object({ month: monthSchema });
