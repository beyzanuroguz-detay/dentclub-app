import { z } from 'zod';

const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

export const sessionSchema = z.object({
  doctorId: z.uuid('Hekim seçilmeli'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih gerekli'),
  durationMin: z.number().int().min(1).max(600).nullish().transform((v) => v ?? null),
  note: opt(2000),
  appointmentId: z.uuid().nullish().transform((v) => v ?? null),
  items: z
    .array(z.object({ planItemId: z.uuid(), completed: z.boolean(), material: opt(200), lot: opt(120), stockLotId: z.uuid().nullish().transform((v) => v ?? null), note: opt(500) }))
    .min(1, 'Seansta yapılan en az bir işlem seçilmeli')
    .max(50),
  ackMissingConsent: z.boolean().default(false),
  approve: z.boolean().default(false),
  satisfactionNote: opt(1000),
});
export type SessionParsed = z.infer<typeof sessionSchema>;

export const approveSessionSchema = z.object({ satisfactionNote: opt(1000) });
