/**
 * Dentclub veri modeli v1 (DENT-27).
 * Kapsam: kullanıcı/rol, vardiya, ünit, kurum, hasta, işlem tipi, randevu,
 * bekleme listesi, erişim logu. Diğer modüller kendi görevleriyle eklenir.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const roleEnum = pgEnum('role', ['YONETICI', 'HEKIM', 'GECE_HEKIMI', 'ASISTAN']);

/** Klinik personeli. Hastalar ayrı tabloda; hasta girişi DENT-20 ile gelir. */
export const users = pgTable('users', {
  id: id(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  phone: text('phone'),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Hekim vardiyaları: randevu yalnız vardiya içinde verilir (gece hekimi 18:00–24:00). */
export const shifts = pgTable(
  'shifts',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** 1 = Pazartesi … 7 = Pazar */
    weekday: smallint('weekday').notNull(),
    startsAt: time('starts_at').notNull(),
    endsAt: time('ends_at').notNull(),
  },
  (t) => [
    index('shifts_user_idx').on(t.userId),
    check('shifts_weekday_chk', sql`${t.weekday} between 1 and 7`),
  ],
);

/** Tedavi üniti (koltuk). Klinikte 3 adet. */
export const units = pgTable('units', {
  id: id(),
  name: text('name').notNull().unique(),
  active: boolean('active').notNull().default(true),
});

/** Anlaşmalı kurum / sigorta. Gizli bilgi: yalnız yönetici görür. */
export const institutions = pgTable('institutions', {
  id: id(),
  name: text('name').notNull().unique(),
  note: text('note'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const patientSourceEnum = pgEnum('patient_source', [
  'KAPIDAN',
  'TAVSIYE',
  'TELEFON',
  'WHATSAPP',
  'INSTAGRAM',
  'WEB',
  'KURUM',
  'DIGER',
]);

export const patients = pgTable(
  'patients',
  {
    id: id(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    /** TC kimlik no; yabancı hastada boş, pasaport dolu. */
    nationalId: text('national_id'),
    passportNo: text('passport_no'),
    nationality: text('nationality'),
    preferredLanguage: text('preferred_language').notNull().default('tr'),
    birthDate: date('birth_date'),
    phone: text('phone').notNull(),
    email: text('email'),
    address: text('address'),
    billingTitle: text('billing_title'),
    billingTaxNo: text('billing_tax_no'),
    billingAddress: text('billing_address'),
    /** Çocuk ya da kısıtlı hastada veli/vasi. */
    guardianName: text('guardian_name'),
    guardianPhone: text('guardian_phone'),
    institutionId: uuid('institution_id').references(() => institutions.id),
    source: patientSourceEnum('source').notNull(),
    referredBy: text('referred_by'),
    note: text('note'),
    kvkkConsentAt: timestamp('kvkk_consent_at', { withTimezone: true }),
    kvkkConsentById: uuid('kvkk_consent_by_id').references(() => users.id),
    /** Aydınlatma metni + açık rıza imzası (PNG data URL). */
    kvkkSignature: text('kvkk_signature'),
    /** Ticari ileti izni ayrı sorulur (İYS). */
    marketingConsent: boolean('marketing_consent').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('patients_national_id_uq').on(t.nationalId).where(sql`${t.nationalId} is not null`),
    uniqueIndex('patients_passport_uq').on(t.passportNo).where(sql`${t.passportNo} is not null`),
    index('patients_phone_idx').on(t.phone),
    index('patients_name_idx').on(t.lastName, t.firstName),
  ],
);

/** İşlem tipleri ve standart randevu süreleri (muayene 20 dk, kanal 60 dk …). */
export const procedureTypes = pgTable('procedure_types', {
  id: id(),
  name: text('name').notNull().unique(),
  defaultDurationMin: integer('default_duration_min').notNull().default(60),
  active: boolean('active').notNull().default(true),
});

export const appointmentStatusEnum = pgEnum('appointment_status', [
  'PLANLANDI',
  'ONAYLANDI',
  'GELDI',
  'ODADA',
  'TAMAMLANDI',
  'GELMEDI',
  'IPTAL',
]);

export const appointments = pgTable(
  'appointments',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    doctorId: uuid('doctor_id').notNull().references(() => users.id),
    unitId: uuid('unit_id').references(() => units.id),
    procedureTypeId: uuid('procedure_type_id').references(() => procedureTypes.id),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    status: appointmentStatusEnum('status').notNull().default('PLANLANDI'),
    isEmergency: boolean('is_emergency').notNull().default(false),
    note: text('note'),
    cancelReason: text('cancel_reason'),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('appointments_doctor_time_idx').on(t.doctorId, t.startsAt),
    index('appointments_unit_time_idx').on(t.unitId, t.startsAt),
    index('appointments_patient_idx').on(t.patientId),
    check('appointments_time_chk', sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

/** Boşalan saat önerilecek hastalar. */
export const waitlist = pgTable('waitlist', {
  id: id(),
  patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
  doctorId: uuid('doctor_id').references(() => users.id),
  procedureTypeId: uuid('procedure_type_id').references(() => procedureTypes.id),
  preferredNote: text('preferred_note'),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** KVKK: kim, hangi hasta kaydına, ne zaman, ne yaptı. */
export const accessLogs = pgTable(
  'access_logs',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id),
    patientId: uuid('patient_id').references(() => patients.id),
    action: text('action').notNull(),
    detail: text('detail'),
    ip: text('ip'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('access_logs_patient_idx').on(t.patientId, t.at), index('access_logs_user_idx').on(t.userId, t.at)],
);

/** Anamnez (DENT-7): her güncelleme yeni sürümdür; eskiler silinmez. */
export const anamnesisRecords = pgTable(
  'anamnesis_records',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    data: jsonb('data').notNull(),
    /** Kayıt anında türetilen kritik uyarılar (listelerde hızlı okumak için). */
    critical: text('critical').array().notNull().default(sql`'{}'::text[]`),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('anamnesis_patient_version_uq').on(t.patientId, t.version)],
);

/** Hekimin kritik uyarıyı gerekçe yazarak geçmesi. */
export const alertOverrides = pgTable(
  'alert_overrides',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id),
    anamnesisVersion: integer('anamnesis_version'),
    reason: text('reason').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('alert_overrides_patient_idx').on(t.patientId, t.at)],
);

/** Muayene (DENT-8): şikayet, bulgular; diş kayıtları muayeneye bağlanabilir. */
export const examinations = pgTable(
  'examinations',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: uuid('doctor_id').notNull().references(() => users.id),
    complaint: text('complaint').notNull(),
    findings: text('findings').notNull(),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [index('examinations_patient_idx').on(t.patientId, t.createdAt)],
);

export const toothRecordKindEnum = pgEnum('tooth_record_kind', ['MEVCUT', 'PLAN']);

/** FDI diş kayıtları: mevcut durum ya da plan. Kapatılan kayıt silinmez, geçmişte kalır. */
export const toothRecords = pgTable(
  'tooth_records',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
    examinationId: uuid('examination_id').references(() => examinations.id),
    tooth: smallint('tooth').notNull(),
    kind: toothRecordKindEnum('kind').notNull(),
    status: text('status').notNull(),
    surfaces: text('surfaces').array().notNull().default(sql`'{}'::text[]`),
    /** Kullanılan malzeme / dolgu markası. */
    material: text('material'),
    note: text('note'),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedById: uuid('closed_by_id').references(() => users.id),
  },
  (t) => [
    index('tooth_records_patient_idx').on(t.patientId, t.tooth),
    check('tooth_records_fdi_chk', sql`(${t.tooth} between 11 and 48 and ${t.tooth} % 10 between 1 and 8) or (${t.tooth} between 51 and 85 and ${t.tooth} % 10 between 1 and 5)`),
  ],
);

/** Röntgen ve fotoğraflar. Dosya diskte (UPLOAD_DIR), burada yalnız kayıt. */
export const patientImages = pgTable(
  'patient_images',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    source: text('source').notNull(),
    teeth: smallint('teeth').array().notNull().default(sql`'{}'::smallint[]`),
    takenAt: date('taken_at').notNull(),
    note: text('note'),
    storageKey: text('storage_key').notNull().unique(),
    mime: text('mime').notNull(),
    bytes: integer('bytes').notNull(),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('patient_images_patient_idx').on(t.patientId, t.takenAt)],
);

/** Klinik fiyat listesi (DENT-9). Tutarlar kuruş. */
export const priceItems = pgTable('price_items', {
  id: id(),
  name: text('name').notNull().unique(),
  category: text('category').notNull(),
  priceKurus: integer('price_kurus').notNull(),
  perTooth: boolean('per_tooth').notNull().default(true),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const planStatusEnum = pgEnum('plan_status', ['TASLAK', 'TEKLIF', 'ONAYLANDI', 'REDDEDILDI', 'REVIZE']);

/** Tedavi planı. Onaylı plan değişince yeni sürüm açılır (root_id aynı, version +1). */
export const treatmentPlans = pgTable(
  'treatment_plans',
  {
    id: id(),
    rootId: uuid('root_id').notNull(),
    version: integer('version').notNull().default(1),
    patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: uuid('doctor_id').notNull().references(() => users.id),
    title: text('title').notNull(),
    status: planStatusEnum('status').notNull().default('TASLAK'),
    discountType: text('discount_type').notNull().default('YOK'),
    discountValue: integer('discount_value').notNull().default(0),
    discountNote: text('discount_note'),
    /** DENT-64: planın ait olduğu muayene (ücret ve ödeme muayene bazlı izlenir). */
    examinationId: uuid('examination_id').references(() => examinations.id, { onDelete: 'set null' }),
    chosenOptionId: uuid('chosen_option_id'),
    rejectReason: text('reject_reason'),
    rejectNote: text('reject_note'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedById: uuid('decided_by_id').references(() => users.id),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('treatment_plans_patient_idx').on(t.patientId),
    index('treatment_plans_exam_idx').on(t.examinationId),
    uniqueIndex('treatment_plans_root_version_uq').on(t.rootId, t.version),
  ],
);

/** Seçenek: A köprü, B implant gibi. */
export const planOptions = pgTable('plan_options', {
  id: id(),
  planId: uuid('plan_id').notNull().references(() => treatmentPlans.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  title: text('title').notNull(),
  sort: smallint('sort').notNull().default(0),
});

/** Kalem: fiyat, eklendiği anda listeden kopyalanır (sonraki liste değişikliği planı bozmaz). */
export const planItems = pgTable(
  'plan_items',
  {
    id: id(),
    optionId: uuid('option_id').notNull().references(() => planOptions.id, { onDelete: 'cascade' }),
    tooth: smallint('tooth'),
    priceItemId: uuid('price_item_id').references(() => priceItems.id),
    name: text('name').notNull(),
    unitKurus: integer('unit_kurus').notNull(),
    qty: smallint('qty').notNull().default(1),
    stage: smallint('stage').notNull().default(1),
    sessions: smallint('sessions').notNull().default(1),
    note: text('note'),
    sort: smallint('sort').notNull().default(0),
  },
  (t) => [index('plan_items_option_idx').on(t.optionId)],
);

// ── Dijital onam (DENT-10) ─────────────────────────────────────────────

/** Onam şablonları. Metin değişince sürüm artar; imzalı onamlar eski metnin kopyasını tutar. */
export const consentTemplates = pgTable('consent_templates', {
  id: id(),
  kind: text('kind').notNull(), // GENEL | ISLEM
  title: text('title').notNull().unique(),
  body: text('body').notNull(),
  aftercare: text('aftercare'),
  priceItemIds: uuid('price_item_ids').array().notNull().default(sql`'{}'::uuid[]`),
  version: integer('version').notNull().default(1),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** İmzalı onam. Süresiz saklanır; güncelleme ve silme yoktur. */
export const patientConsents = pgTable(
  'patient_consents',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    templateId: uuid('template_id').notNull().references(() => consentTemplates.id),
    templateVersion: integer('template_version').notNull(),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    aftercare: text('aftercare'),
    signerName: text('signer_name').notNull(),
    signerRelation: text('signer_relation').notNull(), // HASTA | VELI | VASI
    signature: text('signature').notNull(),
    signedAt: timestamp('signed_at', { withTimezone: true }).notNull().defaultNow(),
    /** Klinikte alan personel; hasta portaldan imzaladıysa boş (signedVia = PORTAL). */
    takenById: uuid('taken_by_id').references(() => users.id),
    signedVia: text('signed_via').notNull().default('KLINIK'), // KLINIK | PORTAL
  },
  (t) => [index('patient_consents_patient_idx').on(t.patientId)],
);

/** Onamın bağlı olduğu tedavi kalemleri (plan revize edilse de işlem + diş ile eşleşir). */
export const consentItems = pgTable(
  'consent_items',
  {
    id: id(),
    consentId: uuid('consent_id').notNull().references(() => patientConsents.id),
    planItemId: uuid('plan_item_id'),
    priceItemId: uuid('price_item_id'),
    tooth: smallint('tooth'),
    name: text('name').notNull(),
  },
  (t) => [index('consent_items_consent_idx').on(t.consentId)],
);

// ── Tedavi seansı (DENT-11) ────────────────────────────────────────────

/** Seans: asistan girer (BEKLIYOR), hekim onaylar (ONAYLANDI). Memnuniyet notu yalnız hekimlere görünür. */
export const treatmentSessions = pgTable(
  'treatment_sessions',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    doctorId: uuid('doctor_id').notNull().references(() => users.id),
    appointmentId: uuid('appointment_id').references(() => appointments.id),
    date: date('date').notNull(),
    durationMin: smallint('duration_min'),
    note: text('note'),
    status: text('status').notNull().default('BEKLIYOR'),
    satisfactionNote: text('satisfaction_note'),
    enteredById: uuid('entered_by_id').notNull().references(() => users.id),
    approvedById: uuid('approved_by_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('treatment_sessions_patient_idx').on(t.patientId, t.date)],
);

export const sessionItems = pgTable(
  'session_items',
  {
    id: id(),
    sessionId: uuid('session_id').notNull().references(() => treatmentSessions.id, { onDelete: 'cascade' }),
    planItemId: uuid('plan_item_id').notNull().references(() => planItems.id),
    completed: boolean('completed').notNull().default(false),
    material: text('material'),
    lot: text('lot'),
    note: text('note'),
    /** Stoktan düşülen lot (DENT-18) */
    stockLotId: uuid('stock_lot_id'),
  },
  (t) => [index('session_items_session_idx').on(t.sessionId), index('session_items_plan_item_idx').on(t.planItemId)],
);

// ── Ayarlar (DENT-12) ──────────────────────────────────────────────────

export const messageChannelEnum = pgEnum('message_channel', ['SMS', 'WHATSAPP', 'EPOSTA']);

/** Hastaya giden mesaj şablonları. {hasta}, {tarih} gibi değişkenler gönderimde doldurulur. */
export const messageTemplates = pgTable(
  'message_templates',
  {
    id: id(),
    event: text('event').notNull(),
    channel: messageChannelEnum('channel').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('message_templates_title_uq').on(t.title)],
);

/** Klinik ayarları (anahtar → JSON). Ör. 'kanallar'. */
export const clinicSettings = pgTable('clinic_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: updatedAt(),
});

/** Eski sistemden aktarılan açılış bakiyesi (borç +, alacak −). Ödeme modülü (DENT-14) bunu başlangıç alır. */
export const openingBalances = pgTable(
  'opening_balances',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
    amountKurus: integer('amount_kurus').notNull(),
    note: text('note'),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('opening_balances_patient_idx').on(t.patientId)],
);

// ── Hekim mobil: bildirimler ve web push abonelikleri (DENT-13) ─────────────

export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    link: text('link'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: createdAt(),
});
// ── Laboratuvar (DENT-15) ──────────────────────────────────────────────

/** Çalışılan laboratuvarlar (klinikte 3 lab; hekim iş başına seçer). */
export const laboratories = pgTable(
  'laboratories',
  {
    id: id(),
    name: text('name').notNull(),
    phone: text('phone'),
    contact: text('contact'),
    note: text('note'),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('laboratories_name_uq').on(t.name)],
);

/** Lab iş emri. Durumu asistan günceller (lab portalı yok); maliyet işe bağlıdır. */
export const labOrders = pgTable(
  'lab_orders',
  {
    id: id(),
    no: serial('no').notNull(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    doctorId: uuid('doctor_id').notNull().references(() => users.id),
    labId: uuid('lab_id').notNull().references(() => laboratories.id),
    planItemId: uuid('plan_item_id').references(() => planItems.id),
    workType: text('work_type').notNull(),
    teeth: text('teeth'),
    shade: text('shade'),
    note: text('note'),
    status: text('status').notNull().default('HAZIRLANIYOR'),
    sentAt: date('sent_at'),
    dueDate: date('due_date').notNull(),
    deliveredAt: date('delivered_at'),
    costKurus: integer('cost_kurus'),
    /** Gecikme bildirimi bir kez gider (DENT-16). */
    lateNotifiedAt: timestamp('late_notified_at', { withTimezone: true }),
    createdById: uuid('created_by_id').notNull().references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('lab_orders_patient_idx').on(t.patientId), index('lab_orders_status_due_idx').on(t.status, t.dueDate)],
);

/** İş emrinin durum geçmişi. */
export const labOrderEvents = pgTable(
  'lab_order_events',
  {
    id: id(),
    orderId: uuid('order_id').notNull().references(() => labOrders.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    note: text('note'),
    userId: uuid('user_id').notNull().references(() => users.id),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('lab_order_events_order_idx').on(t.orderId)],
);

// ── Reçete (DENT-14) ─────────────────────────────────────────────────────

/** Hazır reçete şablonları (ör. çekim sonrası). Kalemler: RxItem[] */
export const rxTemplates = pgTable(
  'rx_templates',
  {
    id: id(),
    name: text('name').notNull(),
    diagnosis: text('diagnosis').notNull(),
    items: jsonb('items').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('rx_templates_name_uq').on(t.name)],
);

/** Yazılan reçete; protokol no = no. Çakışmalar yazıldığı andaki haliyle saklanır. e-Reçete faz 3. */
export const prescriptions = pgTable(
  'prescriptions',
  {
    id: id(),
    no: serial('no').notNull(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    doctorId: uuid('doctor_id').notNull().references(() => users.id),
    diagnosis: text('diagnosis').notNull(),
    items: jsonb('items').notNull(),
    conflicts: jsonb('conflicts').notNull().default(sql`'[]'::jsonb`),
    overrideReason: text('override_reason'),
    anamnesisVersion: integer('anamnesis_version'),
    smsAt: timestamp('sms_at', { withTimezone: true }),
    smsText: text('sms_text'),
    createdAt: createdAt(),
  },
  (t) => [index('prescriptions_patient_idx').on(t.patientId, t.createdAt)],
);

// ── Ödeme ve taksit takibi (DENT-16) ───────────────────────────────────────

/** Onaylı tedavi planının ödeme planı (peşin / taksit / senet). Plan başına bir tane. */
export const paymentPlans = pgTable('payment_plans', {
  id: id(),
  planId: uuid('plan_id').notNull().unique().references(() => treatmentPlans.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  downKurus: integer('down_kurus').notNull().default(0),
  note: text('note'),
  createdById: uuid('created_by_id').references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const installments = pgTable(
  'installments',
  {
    id: id(),
    paymentPlanId: uuid('payment_plan_id').notNull().references(() => paymentPlans.id, { onDelete: 'cascade' }),
    no: smallint('no').notNull(),
    dueDate: date('due_date').notNull(),
    amountKurus: integer('amount_kurus').notNull(),
    note: text('note'),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    /** Gecikme bildirimi (hekim + asistan) bir kez gider. */
    lateNotifiedAt: timestamp('late_notified_at', { withTimezone: true }),
  },
  (t) => [index('installments_plan_idx').on(t.paymentPlanId), index('installments_due_idx').on(t.dueDate)],
);

/** Klinikte alınan ödemenin kaydı. Silinmez; hatalı kayıt gerekçeyle iptal edilir. */
export const payments = pgTable(
  'payments',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    planId: uuid('plan_id').references(() => treatmentPlans.id),
    /** DENT-64: ödemenin sayıldığı muayene (plana bağlıysa planınki). */
    examinationId: uuid('examination_id').references(() => examinations.id, { onDelete: 'set null' }),
    amountKurus: integer('amount_kurus').notNull(),
    method: text('method').notNull(),
    cardInstallments: smallint('card_installments'),
    refund: boolean('refund').notNull().default(false),
    paidAt: date('paid_at').notNull(),
    note: text('note'),
    createdById: uuid('created_by_id').notNull().references(() => users.id),
    createdAt: createdAt(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledById: uuid('cancelled_by_id').references(() => users.id),
    cancelReason: text('cancel_reason'),
  },
  (t) => [index('payments_patient_idx').on(t.patientId), index('payments_plan_idx').on(t.planId), index('payments_exam_idx').on(t.examinationId), index('payments_paid_at_idx').on(t.paidAt), check('payments_amount_pos', sql`${t.amountKurus} > 0`)],
);

/**
 * DENT-64: ödemenin tedavilere dağılımı. Ödeme kaydı tek kalır (mükerrer tahsilat yok);
 * dağıtılmayan kısım avanstır ve sonradan mahsup edilir. İptal edilen ödemenin dağılımı sayılmaz.
 */
export const paymentAllocations = pgTable(
  'payment_allocations',
  {
    id: id(),
    paymentId: uuid('payment_id').notNull().references(() => payments.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id').notNull().references(() => treatmentPlans.id),
    amountKurus: integer('amount_kurus').notNull(),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('payment_alloc_payment_idx').on(t.paymentId), index('payment_alloc_plan_idx').on(t.planId), check('payment_alloc_amount_pos', sql`${t.amountKurus} > 0`)],
);

// ── Kasa kapanışı ve hakediş kilidi (DENT-22) ─────────────────────────

/** Gün sonu kasa sayımı. Kapanan güne ödeme girilmez, ödeme iptal edilmez. */
export const cashClosings = pgTable('cash_closings', {
  day: date('day').primaryKey(),
  totals: jsonb('totals').notNull(),
  expectedCashKurus: integer('expected_cash_kurus').notNull(),
  countedKurus: integer('counted_kurus').notNull(),
  note: text('note'),
  closedById: uuid('closed_by_id').notNull().references(() => users.id),
  closedAt: timestamp('closed_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Ay sonu hakediş dökümü kilidi: kilitlenen ayın satırları dondurulur, o aya ödeme girilmez. */
export const earningLocks = pgTable('earning_locks', {
  month: text('month').primaryKey(),
  rows: jsonb('rows').notNull(),
  unassignedKurus: integer('unassigned_kurus').notNull().default(0),
  lockedById: uuid('locked_by_id').notNull().references(() => users.id),
  lockedAt: timestamp('locked_at', { withTimezone: true }).notNull().defaultNow(),
});

// ── Hatırlatmalar (DENT-17) ────────────────────────────────────────────

/** Hastaya giden her hatırlatmanın kaydı (gönderilen, atlanan, hatalı). Randevu hatırlatmasında onay/erteleme bağlantısı token'ı. */
export const outboundMessages = pgTable(
  'outbound_messages',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
    appointmentId: uuid('appointment_id').references(() => appointments.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    channel: messageChannelEnum('channel'),
    body: text('body'),
    status: text('status').notNull(),
    error: text('error'),
    token: text('token').unique(),
    reply: text('reply'),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    /** Randevu mesajının duyurduğu başlangıç; onay bağlantısı yalnız randevu hâlâ bu saatteyse geçerlidir. */
    slotAt: timestamp('slot_at', { withTimezone: true }),
    /** Bekleyen (BEKLIYOR) mesajın en erken gönderim zamanı. */
    sendAfter: timestamp('send_after', { withTimezone: true }),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('outbound_patient_kind_idx').on(t.patientId, t.kind, t.createdAt), index('outbound_appointment_idx').on(t.appointmentId)],
);

// ── Stok, cihaz ve sterilizasyon (DENT-18) ─────────────────────────────

/** Malzeme kartı. trackLots: lot/seri ve SKT izlenir (implant, greft). */
export const stockItems = pgTable(
  'stock_items',
  {
    id: id(),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('SARF'),
    brand: text('brand'),
    unit: text('unit').notNull().default('adet'),
    minQty: integer('min_qty').notNull().default(0),
    utsCode: text('uts_code'),
    trackLots: boolean('track_lots').notNull().default(false),
    active: boolean('active').notNull().default(true),
    note: text('note'),
    /** Sipariş listesinde "sipariş verildi" işareti; mal kabulde silinir. */
    orderedAt: timestamp('ordered_at', { withTimezone: true }),
    /** Minimum seviye bildirimi bir kez gider; seviye üstüne çıkınca silinir. */
    lowNotifiedAt: timestamp('low_notified_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('stock_items_name_uq').on(t.name)],
);

/** Lot / seri. Lot izlenmeyen malzemede tek "genel" lot (kodsuz) tutulur. */
export const stockLots = pgTable(
  'stock_lots',
  {
    id: id(),
    itemId: uuid('item_id').notNull().references(() => stockItems.id, { onDelete: 'cascade' }),
    lotNo: text('lot_no'),
    serialNo: text('serial_no'),
    barcode: text('barcode'),
    expiryDate: date('expiry_date'),
    qty: integer('qty').notNull().default(0),
    receivedAt: date('received_at').notNull(),
    /** SKT bildirimi bir kez gider. */
    expiryNotifiedAt: timestamp('expiry_notified_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('stock_lots_item_idx').on(t.itemId), check('stock_lots_qty_ck', sql`${t.qty} >= 0`)],
);

/** Stok hareketi (silinmez). qty: giriş +, çıkış −. */
export const stockMoves = pgTable(
  'stock_moves',
  {
    id: id(),
    itemId: uuid('item_id').notNull().references(() => stockItems.id, { onDelete: 'cascade' }),
    lotId: uuid('lot_id').references(() => stockLots.id),
    type: text('type').notNull(),
    qty: integer('qty').notNull(),
    patientId: uuid('patient_id').references(() => patients.id),
    sessionItemId: uuid('session_item_id').references(() => sessionItems.id),
    note: text('note'),
    userId: uuid('user_id').notNull().references(() => users.id),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('stock_moves_item_idx').on(t.itemId, t.at), index('stock_moves_lot_idx').on(t.lotId)],
);

/** Cihaz: kalibrasyon ve bakım tarihleri. notifiedFor: bildirimin gittiği vade (aynı vade için bir kez). */
export const devices = pgTable(
  'devices',
  {
    id: id(),
    name: text('name').notNull(),
    kind: text('kind'),
    serialNo: text('serial_no'),
    isAutoclave: boolean('is_autoclave').notNull().default(false),
    calibrationMonths: smallint('calibration_months'),
    lastCalibration: date('last_calibration'),
    nextCalibration: date('next_calibration'),
    calNotifiedFor: date('cal_notified_for'),
    maintenanceMonths: smallint('maintenance_months'),
    lastMaintenance: date('last_maintenance'),
    nextMaintenance: date('next_maintenance'),
    mntNotifiedFor: date('mnt_notified_for'),
    note: text('note'),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('devices_name_uq').on(t.name)],
);

export const deviceEvents = pgTable(
  'device_events',
  {
    id: id(),
    deviceId: uuid('device_id').notNull().references(() => devices.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    date: date('date').notNull(),
    note: text('note'),
    userId: uuid('user_id').notNull().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('device_events_device_idx').on(t.deviceId, t.date)],
);

/** Otoklav çevrim kaydı; fiş fotoğrafı UPLOAD_DIR altında. */
export const autoclaveCycles = pgTable(
  'autoclave_cycles',
  {
    id: id(),
    deviceId: uuid('device_id').notNull().references(() => devices.id),
    date: date('date').notNull(),
    cycleNo: text('cycle_no').notNull(),
    program: text('program'),
    temperatureC: smallint('temperature_c'),
    minutes: smallint('minutes'),
    result: text('result').notNull(),
    sets: text('sets'),
    note: text('note'),
    receiptKey: text('receipt_key'),
    receiptMime: text('receipt_mime'),
    receiptBytes: integer('receipt_bytes'),
    createdById: uuid('created_by_id').notNull().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('autoclave_cycles_date_idx').on(t.date), uniqueIndex('autoclave_cycles_no_uq').on(t.deviceId, t.cycleNo)],
);

// ── Hasta portalı ve online randevu (DENT-20) ──────────────────────────

/** SMS giriş kodu. Kod düz tutulmaz (sha256); 5 dk geçerli, 5 deneme. */
export const patientOtps = pgTable(
  'patient_otps',
  {
    id: id(),
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: smallint('attempts').notNull().default(0),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('patient_otps_phone_idx').on(t.phone, t.createdAt)],
);

/** Online randevu talebi (portal ya da web sitesi). Asistan randevuya çevirir ya da kapatır. */
export const appointmentRequests = pgTable(
  'appointment_requests',
  {
    id: id(),
    patientId: uuid('patient_id').references(() => patients.id, { onDelete: 'cascade' }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    phone: text('phone').notNull(),
    procedureTypeId: uuid('procedure_type_id').references(() => procedureTypes.id),
    preferredDate: date('preferred_date').notNull(),
    part: text('part').notNull(),
    note: text('note').notNull().default(''),
    status: text('status').notNull().default('BEKLIYOR'),
    appointmentId: uuid('appointment_id').references(() => appointments.id, { onDelete: 'set null' }),
    handledById: uuid('handled_by_id').references(() => users.id),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('appointment_requests_status_idx').on(t.status, t.createdAt), index('appointment_requests_phone_idx').on(t.phone, t.createdAt)],
);

// ── Periodontal ölçüm ve sadakat programı (DENT-24) ────────────────────

export const perioExams = pgTable(
  'perio_exams',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    doctorId: uuid('doctor_id').notNull().references(() => users.id),
    /** FDI → { missing, mobility, furcation, sites: { MB: { pd, rec, bop, plaque, sup } } } */
    teeth: jsonb('teeth').notNull(),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [index('perio_exams_patient_idx').on(t.patientId)],
);

export const loyaltyMoves = pgTable(
  'loyalty_moves',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    points: integer('points').notNull(),
    reason: text('reason').notNull(),
    offerId: uuid('offer_id'),
    createdById: uuid('created_by_id').notNull().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('loyalty_moves_patient_idx').on(t.patientId), check('loyalty_moves_nonzero', sql`${t.points} <> 0`)],
);

export const loyaltyOffers = pgTable(
  'loyalty_offers',
  {
    id: id(),
    patientId: uuid('patient_id').notNull().references(() => patients.id),
    title: text('title').notNull(),
    discountPct: smallint('discount_pct'),
    discountKurus: integer('discount_kurus'),
    /** Puanla verilen teklif: kullanılınca bu kadar puan düşülür */
    points: integer('points'),
    validUntil: date('valid_until').notNull(),
    status: text('status').notNull().default('ACIK'),
    note: text('note'),
    createdById: uuid('created_by_id').notNull().references(() => users.id),
    createdAt: createdAt(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedById: uuid('closed_by_id').references(() => users.id),
  },
  (t) => [index('loyalty_offers_patient_idx').on(t.patientId)],
);
