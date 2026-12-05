import { isMinor, isValidTc, PATIENT_LANGUAGES, PATIENT_SOURCES } from '@dentclub/shared';

export { isValidTc };
import { z } from 'zod';

const phone = z
  .string()
  .transform((v) => v.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, ''))
  .pipe(z.string().length(10, 'Telefon 10 haneli olmalı (5XX XXX XX XX)'));

/** Boş metni null'a çevirir. */
const opt = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));

export const patientSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Ad gerekli'),
    lastName: z.string().trim().min(1, 'Soyad gerekli'),
    nationalId: opt.refine((v) => v === null || isValidTc(v), 'TC kimlik no geçersiz'),
    passportNo: opt,
    nationality: opt,
    preferredLanguage: z
      .string()
      .default('tr')
      .refine((v) => v in PATIENT_LANGUAGES, 'Dil seçimi geçersiz'),
    birthDate: opt.refine((v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v) <= new Date()), 'Doğum tarihi geçersiz'),
    phone,
    email: opt.refine((v) => v === null || z.email().safeParse(v).success, 'E-posta geçersiz'),
    address: opt,
    billingTitle: opt,
    billingTaxNo: opt.refine((v) => v === null || /^\d{10,11}$/.test(v), 'Vergi/TC no 10 ya da 11 haneli olmalı'),
    billingAddress: opt,
    guardianName: opt,
    guardianPhone: z
      .string()
      .nullish()
      .transform((v) => (v ? v.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '') : null))
      .refine((v) => v === null || v.length === 10, 'Veli telefonu 10 haneli olmalı'),
    institutionId: z.uuid().nullish().or(z.literal('').transform(() => null)),
    source: z.enum(PATIENT_SOURCES, { message: 'Hastanın kliniği nereden duyduğu seçilmeli' }),
    referredBy: opt,
    note: opt,
  })
  .superRefine((p, ctx) => {
    if (!p.nationalId && !p.passportNo) {
      ctx.addIssue({ code: 'custom', path: ['nationalId'], message: 'TC kimlik no ya da (yabancı hastada) pasaport no gerekli' });
    }
    if (p.passportNo && !p.nationality) {
      ctx.addIssue({ code: 'custom', path: ['nationality'], message: 'Yabancı hastada uyruk gerekli' });
    }
    if (isMinor(p.birthDate)) {
      if (!p.guardianName) ctx.addIssue({ code: 'custom', path: ['guardianName'], message: '18 yaş altı hastada veli adı gerekli' });
      if (!p.guardianPhone) ctx.addIssue({ code: 'custom', path: ['guardianPhone'], message: '18 yaş altı hastada veli telefonu gerekli' });
    }
  });
export type PatientInputParsed = z.infer<typeof patientSchema>;

export const kvkkSchema = z.object({
  signature: z
    .string()
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'İmza gerekli')
    .max(400_000, 'İmza dosyası çok büyük'),
  marketingConsent: z.boolean(),
});
export type KvkkInput = z.infer<typeof kvkkSchema>;

export const institutionSchema = z.object({
  name: z.string().trim().min(2, 'Kurum adı gerekli'),
  note: opt,
  active: z.boolean().default(true),
});
export type InstitutionInput = z.infer<typeof institutionSchema>;

export const listQuerySchema = z.object({
  q: z.string().default(''),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(20),
  filter: z.enum(['hepsi', 'bugun', 'kvkk-eksik']).default('hepsi'),
});
export type ListQuery = z.infer<typeof listQuerySchema>;
