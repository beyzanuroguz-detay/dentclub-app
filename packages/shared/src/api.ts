import type { ExamAccount } from './visits';
/** API ile arayüz arasında paylaşılan tipler ve etiketler. */

export const APPOINTMENT_STATUSES = [
  'PLANLANDI',
  'ONAYLANDI',
  'GELDI',
  'ODADA',
  'TAMAMLANDI',
  'GELMEDI',
  'IPTAL',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  PLANLANDI: 'Planlandı',
  ONAYLANDI: 'Onaylandı',
  GELDI: 'Geldi',
  ODADA: 'Odada',
  TAMAMLANDI: 'Tamamlandı',
  GELMEDI: 'Gelmedi',
  IPTAL: 'İptal',
};

/** Bir durumdan geçilebilecek durumlar. */
export const APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  PLANLANDI: ['ONAYLANDI', 'GELDI', 'GELMEDI', 'IPTAL'],
  ONAYLANDI: ['GELDI', 'GELMEDI', 'IPTAL'],
  GELDI: ['ODADA', 'IPTAL'],
  ODADA: ['TAMAMLANDI'],
  TAMAMLANDI: [],
  GELMEDI: ['PLANLANDI'],
  IPTAL: [],
};

/** Saati, günü, hekimi ya da süresi değiştirilebilen randevular. */
export const MOVABLE_STATUSES: readonly AppointmentStatus[] = ['PLANLANDI', 'ONAYLANDI'];
/** Takvimde yer tutmayan durumlar: çakışma sayılmaz. */
export const INACTIVE_STATUSES: readonly AppointmentStatus[] = ['IPTAL', 'GELMEDI'];
/** Tek istekte listelenebilecek en fazla gün (ay ızgarası). */
export const APPOINTMENT_RANGE_MAX_DAYS = 42;

export const PATIENT_SOURCES = [
  'KAPIDAN',
  'TAVSIYE',
  'TELEFON',
  'WHATSAPP',
  'INSTAGRAM',
  'WEB',
  'KURUM',
  'DIGER',
] as const;
export type PatientSource = (typeof PATIENT_SOURCES)[number];

export const PATIENT_SOURCE_LABELS: Record<PatientSource, string> = {
  KAPIDAN: 'Kapıdan',
  TAVSIYE: 'Tavsiye',
  TELEFON: 'Telefon',
  WHATSAPP: 'WhatsApp',
  INSTAGRAM: 'Instagram',
  WEB: 'Web sitesi',
  KURUM: 'Anlaşmalı kurum',
  DIGER: 'Diğer',
};

export interface Named {
  id: string;
  name: string;
}

export interface ShiftView {
  /** 1 = Pazartesi … 7 = Pazar */
  weekday: number;
  /** 'HH:MM' */
  startsAt: string;
  /** 'HH:MM'; '00:00' gece yarısı demektir */
  endsAt: string;
}

export interface MetaView {
  units: Named[];
  doctors: (Named & { role: 'YONETICI' | 'HEKIM' | 'GECE_HEKIMI'; shifts: ShiftView[] })[];
  procedureTypes: (Named & { defaultDurationMin: number })[];
}

export interface PatientSummary {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  nationalId: string | null;
  noShowCount: number;
}

export interface AppointmentView {
  id: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  isEmergency: boolean;
  note: string | null;
  patient: { id: string; name: string; phone: string; noShowCount: number; alerts: string[] };
  doctor: Named;
  unit: Named | null;
  procedure: Named | null;
}

export interface DashboardToday {
  date: string;
  counts: Record<AppointmentStatus, number> & { total: number };
  /** Şu an devam eden randevuya göre ünit durumu. */
  units: { id: string; name: string; busyWith: string | null; until: string | null }[];
  /** Gelmesi beklenen sıradaki randevular. */
  upcoming: AppointmentView[];
  /** Bekleme salonundakiler (GELDI). */
  waiting: AppointmentView[];
}

export const REPORT_PERIODS = ['week', 'month', 'quarter'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export interface ReportSummary {
  period: ReportPeriod;
  from: string;
  to: string;
  /** Dönemdeki randevular (iptaller hariç); hafta/ay için gün, çeyrek için hafta dilimleri. */
  buckets: { start: string; label: string; count: number; isCurrent: boolean }[];
  total: number;
  previousTotal: number;
  /** Dönemde kaydı açılan hastaların kaynağı, çoktan aza. */
  sources: { source: PatientSource; count: number }[];
  newPatients: number;
  /** Son 8 haftanın gelmeme oranı (%), eskiden yeniye. */
  noShow: { weekStart: string; rate: number | null }[];
  /** Hekim başına randevu ve vardiya doluluğu (%). */
  doctors: { id: string; name: string; appointments: number; occupancy: number | null }[];
}

/** Raporlar sayfası (Y-01…Y-06) tarih aralığı: başlangıç ve bitiş dahil, en çok 366 gün. */
export const REPORT_MAX_DAYS = 366;
export function reportRangeError(from: string, to: string): string | null {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from) || !re.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) return 'Tarihler YYYY-AA-GG olmalı.';
  if (from > to) return 'Başlangıç bitişten sonra olamaz.';
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > REPORT_MAX_DAYS) return `En çok ${REPORT_MAX_DAYS} günlük rapor alınabilir.`;
  return null;
}
/** Yüzde (yuvarlanmış); payda 0 ise null. */
export const percent = (part: number, whole: number): number | null => (whole ? Math.round((part / whole) * 100) : null);

export interface ReportDoctorRow {
  id: string;
  name: string;
  role: StaffRole;
  /** İptal hariç randevu, tamamlanan ve gelmeyen. */
  appointments: number;
  completed: number;
  noShow: number;
  noShowRate: number | null;
  /** Dönemde karara bağlanan teklifler. */
  accepted: number;
  rejected: number;
}

export interface ReportDetail {
  from: string;
  to: string;
  /** Y-01 günlük özet. Ciro ve hakediş ilk sürümde yok (DENT-50). */
  daily: { date: string; appointments: number; completed: number; noShow: number; newPatients: number }[];
  /** Y-02 hekim bazında iş (gece hekimi role ile ayrılır). */
  doctors: ReportDoctorRow[];
  /** Y-03 hasta kaynağı. */
  sources: { source: PatientSource; count: number }[];
  /** Y-04 teklif kabul/ret: dönemde karara bağlananlar; bekleyen = şu an teklifte. */
  offers: { accepted: number; rejected: number; pending: number; rate: number | null; reasons: { reason: RejectReason; count: number }[] };
  /** Y-05 açık bakiye (bugün itibarıyla). */
  balance: { totalKurus: number; patientCount: number; patients: { id: string; name: string; doctor: string | null; remainingKurus: number }[] };
  /** Y-06 gelmeme: zamanı geçmiş, iptal edilmemiş randevular içinde gelmeyen. */
  noShow: { due: number; missed: number; rate: number | null };
  /** Operasyon uyarıları (bugün itibarıyla); tüm hekimleri göremeyene null. */
  ops: { unfinished: number; lateLab: number } | null;
}

/** Hastanın bugünkü klinik içi durumu (K-01/K-02 statü rozeti). */
export const PATIENT_VISIT_STATES = ['YOK', 'BEKLENIYOR', 'BEKLIYOR', 'ODADA', 'CIKTI'] as const;
export type PatientVisitState = (typeof PATIENT_VISIT_STATES)[number];
export const PATIENT_VISIT_LABELS: Record<PatientVisitState, string> = {
  YOK: 'Bugün randevusu yok',
  BEKLENIYOR: 'Bekleniyor',
  BEKLIYOR: 'Bekliyor',
  ODADA: 'İşlemde',
  CIKTI: 'Çıktı',
};

export interface PatientListItem extends PatientSummary {
  birthDate: string | null;
  kvkk: boolean;
  lastVisit: string | null;
  nextVisit: string | null;
  visitState: PatientVisitState;
  alerts: string[];
}

export interface PatientPage {
  items: PatientListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** Hasta kartı. `institution` yalnız kurum:oku yetkisinde dolar. */
export interface PatientDetail {
  id: string;
  firstName: string;
  lastName: string;
  nationalId: string | null;
  passportNo: string | null;
  nationality: string | null;
  preferredLanguage: string;
  birthDate: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  billingTitle: string | null;
  billingTaxNo: string | null;
  billingAddress: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  institution: Named | null;
  source: PatientSource;
  referredBy: string | null;
  note: string | null;
  kvkk: { at: string; by: string | null; hasSignature: boolean } | null;
  marketingConsent: boolean;
  noShowCount: number;
  visitState: PatientVisitState;
  /** Son anamnezdeki kritik uyarılar. */
  alerts: string[];
  anamnesisDue: boolean;
  appointments: AppointmentView[];
  createdAt: string;
}

export interface PatientInput {
  firstName: string;
  lastName: string;
  nationalId?: string | null;
  passportNo?: string | null;
  nationality?: string | null;
  /** Yabancı uyruklu: TC zorunlu değil, TC / pasaport no ve uyruk isteğe bağlı. */
  foreign?: boolean;
  preferredLanguage?: string;
  birthDate?: string | null;
  phone: string;
  email?: string | null;
  address?: string | null;
  billingTitle?: string | null;
  billingTaxNo?: string | null;
  billingAddress?: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  institutionId?: string | null;
  source: PatientSource;
  referredBy?: string | null;
  note?: string | null;
}

export interface KvkkConsentInput {
  /** İmza çizimi (PNG data URL). */
  signature: string;
  marketingConsent: boolean;
}

export interface InstitutionView extends Named {
  note: string | null;
  active: boolean;
  patientCount: number;
}

export const PATIENT_LANGUAGES: Record<string, string> = {
  tr: 'Türkçe',
  en: 'İngilizce',
  de: 'Almanca',
  ru: 'Rusça',
  ar: 'Arapça',
  fr: 'Fransızca',
};

/** 18 yaş altı mı (veli zorunluluğu için). */
export function isMinor(birthDate: string | null | undefined, today = new Date()): boolean {
  if (!birthDate) return false;
  const b = new Date(birthDate + 'T00:00:00');
  let age = today.getFullYear() - b.getFullYear();
  const m = today.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < b.getDate())) age--;
  return age < 18;
}

export function visitStateOf(statuses: AppointmentStatus[]): PatientVisitState {
  if (statuses.includes('ODADA')) return 'ODADA';
  if (statuses.includes('GELDI')) return 'BEKLIYOR';
  if (statuses.some((s) => s === 'PLANLANDI' || s === 'ONAYLANDI')) return 'BEKLENIYOR';
  if (statuses.includes('TAMAMLANDI')) return 'CIKTI';
  return 'YOK';
}

/** TC kimlik no doğrulaması (11 hane + iki kontrol hanesi). */
export function isValidTc(tc: string): boolean {
  if (!/^[1-9]\d{10}$/.test(tc)) return false;
  const d = tc.split('').map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  if ((((odd * 7 - even) % 10) + 10) % 10 !== d[9]) return false;
  return d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}

/** Ayarlar > Kullanıcılar (DENT-40). Hasta rolü burada verilmez (hasta girişi DENT-20). */
export const STAFF_ROLES = ['YONETICI', 'HEKIM', 'GECE_HEKIMI', 'ASISTAN'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  YONETICI: 'Yönetici hekim',
  HEKIM: 'Hekim',
  GECE_HEKIMI: 'Gece hekimi',
  ASISTAN: 'Asistan',
};
export const STAFF_ROLE_HINTS: Record<StaffRole, string> = {
  YONETICI: 'Her şeyi görür: kurumlar, hakediş, ayarlar, kullanıcılar. Fiyat listesi ve indirim yalnız bu rolde.',
  HEKIM: 'Hasta, plan, seans; diğer hekimlerin rakamlarını görür. Fiyat ve indirim değiştiremez.',
  GECE_HEKIMI: 'Yalnız kendi vardiyası ve rakamları; fiyat ve indirim değiştiremez.',
  ASISTAN: 'Randevu, hasta kaydı, ödeme alma. Hakediş ve kurumları görmez.',
};
export const isDoctorRole = (r: string) => r === 'YONETICI' || r === 'HEKIM' || r === 'GECE_HEKIMI';

export interface StaffUser {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: StaffRole;
  active: boolean;
  shifts: ShiftView[];
  createdAt: string;
}

export interface StaffUserInput {
  fullName: string;
  email: string;
  phone?: string | null;
  role: StaffRole;
  active: boolean;
  /** Yalnız hekim rollerinde; asistanda boş. */
  shifts: ShiftView[];
  /** Yalnız yeni kullanıcıda zorunlu (ilk şifre). */
  password?: string;
}

// ── Anamnez (DENT-7) ─────────────────────────────────────────────────────

export const ANAMNESIS_DISEASES = {
  KALP: 'Kalp hastalığı / kalp kapak hastalığı',
  HIPERTANSIYON: 'Yüksek tansiyon',
  DIYABET: 'Diyabet (şeker)',
  ASTIM: 'Astım / KOAH',
  KANAMA: 'Kanama-pıhtılaşma bozukluğu',
  EPILEPSI: 'Epilepsi (sara)',
  BOBREK: 'Böbrek hastalığı',
  KARACIGER: 'Karaciğer hastalığı',
  TIROID: 'Tiroid hastalığı',
  KANSER: 'Kanser / radyoterapi / kemoterapi',
  OSTEOPOROZ: 'Kemik erimesi (osteoporoz)',
  ROMATIZMA: 'Romatizmal hastalık',
} as const;
export const ANAMNESIS_INFECTIONS = {
  HEPATIT_B: 'Hepatit B',
  HEPATIT_C: 'Hepatit C',
  HIV: 'HIV',
  TUBERKULOZ: 'Tüberküloz (verem)',
  UCUK: 'Aktif uçuk',
} as const;
export const ANAMNESIS_ALLERGIES = {
  PENISILIN: 'Penisilin',
  LOKAL_ANESTEZIK: 'Lokal anestezik (uyuşturma)',
  LATEKS: 'Lateks (eldiven)',
  NSAII: 'Ağrı kesici / aspirin (NSAİİ)',
} as const;
export const ANAMNESIS_MED_FLAGS = {
  KAN_SULANDIRICI: 'Kan sulandırıcı (aspirin, coumadin, NOAC…)',
  BIFOSFONAT: 'Kemik erimesi ilacı (bifosfonat)',
  KORTIZON: 'Kortizon (uzun süreli)',
} as const;
export const PREGNANCY_STATES = { YOK: 'Yok', GEBE: 'Gebe', EMZIRIYOR: 'Emziriyor', BILINMIYOR: 'Bilinmiyor' } as const;
export const HABIT_LEVELS = { YOK: 'Kullanmıyor', ARA_SIRA: 'Ara sıra', DUZENLI: 'Düzenli' } as const;

export interface AnamnesisData {
  diseases: (keyof typeof ANAMNESIS_DISEASES)[];
  diseasesOther: string;
  medications: string;
  medFlags: (keyof typeof ANAMNESIS_MED_FLAGS)[];
  pregnancy: keyof typeof PREGNANCY_STATES;
  pregnancyWeek: number | null;
  infections: (keyof typeof ANAMNESIS_INFECTIONS)[];
  allergies: (keyof typeof ANAMNESIS_ALLERGIES)[];
  allergiesOther: string;
  surgeries: string;
  smoking: keyof typeof HABIT_LEVELS;
  cigarettesPerDay: number | null;
  alcohol: keyof typeof HABIT_LEVELS;
  notes: string;
}

export const EMPTY_ANAMNESIS: AnamnesisData = {
  diseases: [], diseasesOther: '', medications: '', medFlags: [], pregnancy: 'YOK', pregnancyWeek: null,
  infections: [], allergies: [], allergiesOther: '', surgeries: '', smoking: 'YOK', cigarettesPerDay: null, alcohol: 'YOK', notes: '',
};

/** İşlem öncesi hekimin mutlaka görmesi gerekenler. Kural tek yerde: API kaydederken ve önizleme aynı fonksiyonu kullanır. */
export function criticalAlerts(d: AnamnesisData): string[] {
  const out: string[] = [];
  for (const a of d.allergies) out.push(`${ANAMNESIS_ALLERGIES[a]} alerjisi`);
  if (d.allergiesOther.trim()) out.push(`Alerji: ${d.allergiesOther.trim()}`);
  if (d.medFlags.includes('KAN_SULANDIRICI')) out.push('Kan sulandırıcı kullanıyor');
  if (d.medFlags.includes('BIFOSFONAT')) out.push('Bifosfonat kullanıyor (çekim/implant riski)');
  if (d.diseases.includes('KANAMA')) out.push('Kanama-pıhtılaşma bozukluğu');
  if (d.diseases.includes('KALP')) out.push('Kalp hastalığı');
  if (d.diseases.includes('DIYABET')) out.push('Diyabet');
  if (d.diseases.includes('EPILEPSI')) out.push('Epilepsi');
  if (d.diseases.includes('KANSER')) out.push('Kanser / radyoterapi öyküsü');
  if (d.pregnancy === 'GEBE') out.push(d.pregnancyWeek ? `Gebe (${d.pregnancyWeek}. hafta)` : 'Gebe');
  for (const i of d.infections) out.push(ANAMNESIS_INFECTIONS[i]);
  return out;
}

/** Anamnez 6 ayda bir güncellenir. */
export const ANAMNESIS_REFRESH_DAYS = 182;
export function anamnesisDue(updatedAt: string | null, now = new Date()): boolean {
  return !updatedAt || now.getTime() - new Date(updatedAt).getTime() > ANAMNESIS_REFRESH_DAYS * 86_400_000;
}

export interface AnamnesisVersion {
  version: number;
  data: AnamnesisData;
  critical: string[];
  by: string | null;
  at: string;
}

export interface AnamnesisView {
  current: AnamnesisVersion | null;
  /** Yeniden eskiye; veri olmadan özet. */
  history: Omit<AnamnesisVersion, 'data'>[];
  due: boolean;
  /** Bu kullanıcının bugün gerekçe yazarak geçtiği uyarılar. */
  overriddenToday: { by: string; reason: string; at: string } | null;
}

// ── Muayene, FDI diş şeması, görüntüler (DENT-8) ────────────────────────────

/** FDI: kalıcı 11–18, 21–28, 31–38, 41–48; süt 51–55, 61–65, 71–75, 81–85. Hasta karşıdan bakılır gibi dizilir. */
export const FDI_PERMANENT = {
  upper: [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
  lower: [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38],
} as const;
export const FDI_PRIMARY = {
  upper: [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
  lower: [85, 84, 83, 82, 81, 71, 72, 73, 74, 75],
} as const;
export function isValidTooth(n: number): boolean {
  const q = Math.floor(n / 10);
  const t = n % 10;
  return (q >= 1 && q <= 4 && t >= 1 && t <= 8) || (q >= 5 && q <= 8 && t >= 1 && t <= 5);
}
export const isPrimaryTooth = (n: number) => n >= 51;

/** Diş durumları. Aynı kod hem mevcut durum hem plan için kullanılır; renk türe göre ayrılır. */
export const TOOTH_STATUSES = {
  CURUK: 'Çürük',
  DOLGU: 'Dolgu',
  KANAL: 'Kanal tedavisi',
  KRON: 'Kron / kaplama',
  KOPRU: 'Köprü',
  IMPLANT: 'İmplant',
  EKSIK: 'Eksik diş',
  CEKIM: 'Çekim',
  KIRIK: 'Kırık',
  APSE: 'Apse / lezyon',
  TASI: 'Diş taşı',
  DIGER: 'Diğer',
} as const;
export type ToothStatus = keyof typeof TOOTH_STATUSES;
/** Yüzeyler: Mezial, Okluzal/İnsizal, Distal, Bukkal/Labial, Lingual/Palatinal. */
export const TOOTH_SURFACES = { M: 'Mezial', O: 'Okluzal', D: 'Distal', B: 'Bukkal', L: 'Lingual' } as const;
export type ToothSurface = keyof typeof TOOTH_SURFACES;
/** Yüzey seçilebilen durumlar. */
export const SURFACE_STATUSES: ToothStatus[] = ['CURUK', 'DOLGU', 'KIRIK'];
/** Malzeme/marka sorulan durumlar. */
export const MATERIAL_STATUSES: ToothStatus[] = ['DOLGU', 'KANAL', 'KRON', 'KOPRU', 'IMPLANT'];

export type ToothRecordKind = 'MEVCUT' | 'PLAN';

export interface ToothRecordView {
  id: string;
  tooth: number;
  kind: ToothRecordKind;
  status: ToothStatus;
  surfaces: ToothSurface[];
  material: string | null;
  note: string | null;
  examinationId: string | null;
  by: string | null;
  at: string;
  /** Kapatılan kayıt (plan yapıldı, durum değişti) geçmişte kalır. */
  closedAt: string | null;
}

export interface ToothRecordInput {
  tooth: number;
  kind: ToothRecordKind;
  status: ToothStatus;
  surfaces?: ToothSurface[];
  material?: string | null;
  note?: string | null;
}

export interface ExaminationView {
  id: string;
  at: string;
  doctor: Named;
  complaint: string;
  findings: string;
  note: string | null;
  records: ToothRecordView[];
}

export interface ExaminationInput {
  complaint: string;
  findings: string;
  note?: string | null;
  records: ToothRecordInput[];
}

export const IMAGE_KINDS = { PANORAMIK: 'Panoramik röntgen', PERIAPIKAL: 'Periapikal röntgen', BITEWING: 'Bitewing', FOTO: 'Ağız içi fotoğraf', DIGER: 'Diğer' } as const;
export type ImageKind = keyof typeof IMAGE_KINDS;
export const IMAGE_SOURCES = { MYRAY_X6: 'Myray X6', WOODPECKER: 'Woodpecker', KAMERA: 'Kamera / telefon', DIGER: 'Diğer' } as const;
export type ImageSource = keyof typeof IMAGE_SOURCES;
export const IMAGE_MAX_BYTES = 25 * 1024 * 1024;
export const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface PatientImageView {
  id: string;
  kind: ImageKind;
  source: ImageSource;
  teeth: number[];
  takenAt: string;
  note: string | null;
  mime: string;
  bytes: number;
  by: string | null;
  createdAt: string;
}

export interface ImageUploadMeta {
  kind: ImageKind;
  source: ImageSource;
  teeth: number[];
  takenAt: string;
  note?: string | null;
}

/** Şema görünümü: her diş için açık (kapatılmamış) kayıtlar. */
export interface DentalChartView {
  records: ToothRecordView[];
  examinations: Omit<ExaminationView, 'records'>[];
}

// ── Tedavi planı ve teklif (DENT-9) ────────────────────────────────────────

/** Para tutarları kuruş olarak tamsayı tutulur (kayan nokta hatası olmasın). */
export const formatTRY = (kurus: number) =>
  new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: kurus % 100 ? 2 : 0 }).format(kurus / 100);

export interface PriceItem {
  id: string;
  name: string;
  category: string;
  priceKurus: number;
  /** Diş başına mı (dolgu, kanal), tek kalem mi (diş taşı temizliği)? */
  perTooth: boolean;
  active: boolean;
}
export interface PriceItemInput {
  name: string;
  category: string;
  priceKurus: number;
  perTooth: boolean;
  active: boolean;
}

export const PLAN_STATUSES = ['TASLAK', 'TEKLIF', 'ONAYLANDI', 'REDDEDILDI', 'REVIZE'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
  TASLAK: 'Taslak',
  TEKLIF: 'Teklif verildi',
  ONAYLANDI: 'Onaylandı',
  REDDEDILDI: 'Reddedildi',
  REVIZE: 'Yeni sürüm yapıldı',
};

export const REJECT_REASONS = { FIYAT: 'Fiyat', ZAMAN: 'Zaman / takvim', BASKA_KLINIK: 'Başka klinik', KORKU: 'Tedavi korkusu', DIGER: 'Diğer' } as const;
export type RejectReason = keyof typeof REJECT_REASONS;

export type DiscountType = 'YOK' | 'TUTAR' | 'YUZDE';

export interface PlanItemView {
  id: string;
  tooth: number | null;
  priceItemId: string | null;
  name: string;
  unitKurus: number;
  qty: number;
  /** Aşama (1 = ilk yapılacaklar). */
  stage: number;
  sessions: number;
  note: string | null;
}
export interface PlanOptionView {
  id: string;
  label: string;
  title: string;
  items: PlanItemView[];
  subtotalKurus: number;
  discountKurus: number;
  totalKurus: number;
}
export interface PlanView {
  id: string;
  patient: { id: string; name: string };
  doctor: Named;
  title: string;
  status: PlanStatus;
  version: number;
  rootId: string;
  discountType: DiscountType;
  discountValue: number;
  discountNote: string | null;
  options: PlanOptionView[];
  chosenOptionId: string | null;
  rejectReason: RejectReason | null;
  rejectNote: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** Sürüm zinciri, yeniden eskiye. */
  versions: { id: string; version: number; status: PlanStatus; createdAt: string }[];
}
export interface PlanSummary {
  id: string;
  patient: { id: string; name: string };
  doctor: Named;
  title: string;
  status: PlanStatus;
  version: number;
  optionCount: number;
  /** Onaylıysa seçilen seçeneğin, değilse en düşük seçeneğin toplamı. */
  totalKurus: number;
  rejectReason: RejectReason | null;
  updatedAt: string;
}

export interface PlanItemInput {
  tooth?: number | null;
  priceItemId: string;
  qty?: number;
  stage?: number;
  sessions?: number;
  note?: string | null;
  /** Yalnız yönetici hekim kalem fiyatını değiştirebilir (plan:indirim); verilmezse listeden alınır. */
  unitKurus?: number;
}
export interface PlanInput {
  title: string;
  doctorId?: string;
  /** DENT-64: planın ait olduğu muayene; boşsa hastanın son muayenesi. */
  examinationId?: string | null;
  options: { label: string; title: string; items: PlanItemInput[] }[];
  discountType: DiscountType;
  discountValue: number;
  discountNote?: string | null;
}

/** İndirim, seçeneğin ara toplamına uygulanır; toplam sıfırın altına inmez. */
export function discountOf(subtotal: number, type: DiscountType, value: number): number {
  if (type === 'TUTAR') return Math.min(subtotal, Math.max(0, Math.round(value)));
  if (type === 'YUZDE') return Math.round((subtotal * Math.min(100, Math.max(0, value))) / 100);
  return 0;
}

// ── Dijital onam ve bilgilendirme (DENT-10) ────────────────────────────────

/** GENEL: TDB genel onam (her hastadan bir kez); ISLEM: işleme özel onam. */
export type ConsentKind = 'GENEL' | 'ISLEM';
export const SIGNER_RELATIONS = { HASTA: 'Hastanın kendisi', VELI: 'Veli', VASI: 'Vasi' } as const;
export type SignerRelation = keyof typeof SIGNER_RELATIONS;

export interface ConsentTemplate {
  id: string;
  kind: ConsentKind;
  title: string;
  /** Hastanın okuyup imzaladığı metin. */
  body: string;
  /** İşlem sonrası hastaya verilen bilgilendirme (fiyat içermez). */
  aftercare: string | null;
  /** Bu onamı gerektiren fiyat listesi işlemleri. */
  priceItemIds: string[];
  version: number;
  active: boolean;
}
export interface ConsentTemplateInput {
  kind: ConsentKind;
  title: string;
  body: string;
  aftercare?: string | null;
  priceItemIds: string[];
  active: boolean;
}

/** İmzalı onam: imza anındaki metnin kopyası saklanır, silinmez. */
export interface PatientConsentView {
  id: string;
  templateId: string;
  kind: ConsentKind;
  title: string;
  templateVersion: number;
  body: string;
  aftercare: string | null;
  /** Bağlı tedavi kalemleri (plan kalemi + diş + işlem adı). */
  items: { planItemId: string; tooth: number | null; name: string }[];
  signerName: string;
  signerRelation: SignerRelation;
  signedAt: string;
  takenBy: string;
}
export interface ConsentInput {
  templateId: string;
  planItemIds: string[];
  signerName: string;
  signerRelation: SignerRelation;
  signature: string;
}

/** Onam durumu: genel onam var mı, onaylı plan kalemlerinden hangilerinin onamı eksik. */
export interface ConsentStatus {
  general: boolean;
  missing: { planItemId: string; planId: string; tooth: number | null; name: string; templateId: string | null; templateTitle: string | null }[];
}

// ── Tedavi seansı ve aşamalı takip (DENT-11) ───────────────────────────────

/** Asistan girer (BEKLIYOR), hekim onaylar (ONAYLANDI). */
export type SessionStatus = 'BEKLIYOR' | 'ONAYLANDI';
export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = { BEKLIYOR: 'Hekim onayı bekliyor', ONAYLANDI: 'Onaylandı' };
/** Bu süreden uzun ara verilen aşamalı tedavi "gecikti" sayılır (gün). */
export const STAGE_DELAY_DAYS = 30;

export interface SessionItemView {
  id: string;
  planItemId: string;
  tooth: number | null;
  name: string;
  /** Bu seansla kalem bitti mi? */
  completed: boolean;
  material: string | null;
  /** İmplant/malzeme seri-lot (barkod okuyucuyla girilebilir). */
  lot: string | null;
  /** Stoktan düşülen lot (DENT-18) */
  stockLotId?: string | null;
  note: string | null;
}
export interface SessionView {
  id: string;
  patientId: string;
  doctor: Named;
  date: string;
  durationMin: number | null;
  note: string | null;
  status: SessionStatus;
  items: SessionItemView[];
  enteredBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  /** Yalnız memnuniyet:oku yetkisinde dolar. */
  satisfactionNote?: string | null;
  createdAt: string;
}
export interface SessionInput {
  doctorId: string;
  date: string;
  durationMin?: number | null;
  note?: string | null;
  appointmentId?: string | null;
  items: { planItemId: string; completed: boolean; material?: string | null; lot?: string | null; stockLotId?: string | null; note?: string | null }[];
  /** Onamı eksik kalem varsa kullanıcı uyarıyı görüp devam ettiğini bildirir. */
  ackMissingConsent?: boolean;
  /** Hekim girerken doğrudan onaylayabilir. */
  approve?: boolean;
  satisfactionNote?: string | null;
}

/** Onaylı plan kaleminin ilerlemesi. */
export interface PlanProgressItem {
  planItemId: string;
  planId: string;
  planTitle: string;
  tooth: number | null;
  name: string;
  stage: number;
  sessionsPlanned: number;
  sessionsDone: number;
  completed: boolean;
  lastAt: string | null;
}
export interface PatientProgress {
  items: PlanProgressItem[];
  /** Sıradaki aşama gecikmişse açıklama. */
  delay: { planId: string; planTitle: string; stage: number; days: number } | null;
}
/** Tedavi Planları > Geciken aşamalar. */
export interface DelayedTreatment {
  patient: { id: string; name: string; phone: string };
  planId: string;
  planTitle: string;
  stage: number;
  nextItems: string[];
  lastAt: string | null;
  days: number;
}

// ── Ayarlar: erişim logu, mesaj şablonları, veri aktarımı, yedek (DENT-12) ──

export interface AccessLogEntry {
  id: string;
  at: string;
  user: Named | null;
  patient: Named | null;
  action: string;
  detail: string | null;
}

export interface AccessLogPage {
  items: AccessLogEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AccessLogQuery {
  userId?: string;
  patientId?: string;
  /** Hasta adı / soyadı içinde arama */
  q?: string;
  /** İşlem öneki: 'hasta', 'plan', 'onam' … */
  action?: string;
  from?: string;
  to?: string;
  page?: number;
}

/** İşlem kodunun ekranda okunacak adı ("hasta:goruntule" → "Hasta · görüntüle"). */
export function accessActionLabel(action: string): string {
  const [area, verb = ''] = action.split(':');
  const AREA: Record<string, string> = {
    hasta: 'Hasta', randevu: 'Randevu', plan: 'Tedavi planı', onam: 'Onam', 'onam-sablon': 'Onam şablonu', seans: 'Seans',
    anamnez: 'Anamnez', muayene: 'Muayene', dis: 'Diş şeması', sema: 'Diş şeması', goruntu: 'Görüntü', kullanici: 'Kullanıcı',
    fiyat: 'Fiyat listesi', kurum: 'Kurum', rapor: 'Rapor', log: 'Erişim logu', mesaj: 'Mesaj', aktarim: 'Veri aktarımı', yedek: 'Yedek', lab: 'Laboratuvar', recete: 'Reçete', 'recete-sablon': 'Reçete şablonu', odeme: 'Ödeme', 'odeme-plani': 'Ödeme planı', stok: 'Stok', cihaz: 'Cihaz', otoklav: 'Sterilizasyon',
  };
  const VERB: Record<string, string> = {
    goruntule: 'görüntüle', olustur: 'oluştur', guncelle: 'güncelle', 'sifre-sifirla': 'şifre sıfırla', calistir: 'çalıştır',
    'kayit-ekle': 'kayıt ekle', 'kayit-kapat': 'kayıt kapat', 'uyari-gecildi': 'uyarı geçildi', 'surum-goruntule': 'sürüm görüntüle',
    'imza-goruntule': 'imza görüntüle', 'kvkk-imza-goruntule': 'KVKK imzası görüntüle', 'yeni-surum': 'yeni sürüm', ac: 'aç',
    'sablon-ekle': 'şablon ekle', 'sablon-guncelle': 'şablon güncelle', 'kanal-guncelle': 'kanal ayarı', yukle: 'yükle', 'geciken-liste': 'geciken liste', durum: 'durum değişti', sms: 'SMS', iptal: 'iptal', hatirlat: 'hatırlatma', tasi: 'taşı', 'mesai-disi': 'mesai dışı onayı', listele: 'listele',
  };
  return `${AREA[area] ?? area} · ${VERB[verb] ?? verb.replace(/-/g, ' ')}`.trim();
}

export const ACCESS_LOG_AREAS = ['hasta', 'randevu', 'plan', 'onam', 'seans', 'anamnez', 'muayene', 'dis', 'goruntu', 'kullanici', 'aktarim', 'mesaj', 'yedek', 'lab', 'recete', 'odeme', 'stok', 'cihaz', 'otoklav'] as const;

export const MESSAGE_CHANNELS = { SMS: 'SMS', WHATSAPP: 'WhatsApp', EPOSTA: 'E-posta' } as const;
export type MessageChannel = keyof typeof MESSAGE_CHANNELS;

export const MESSAGE_EVENTS = {
  RANDEVU_ONAY: 'Randevu oluşturulunca',
  RANDEVU_HATIRLATMA: 'Randevu hatırlatma',
  RANDEVU_DEGISIKLIK: 'Randevu saati değişince',
  TEDAVI_SONRASI: 'Tedavi sonrası bilgilendirme',
  KONTROL_HATIRLATMA: 'Kontrol zamanı',
  ODEME_HATIRLATMA: 'Ödeme hatırlatma',
  DOGUM_GUNU: 'Doğum günü',
  KAMPANYA: 'Kampanya / duyuru',
  YARIM_TEDAVI: 'Yarım kalan tedavi',
  UZUN_SURE: 'Uzun süredir gelmeyen',
} as const;
export type MessageEvent = keyof typeof MESSAGE_EVENTS;
/** Ticari ileti: yalnız İYS izni olan hastaya gider. */
export const MARKETING_EVENTS: MessageEvent[] = ['KONTROL_HATIRLATMA', 'UZUN_SURE', 'DOGUM_GUNU', 'KAMPANYA'];

export const MESSAGE_VARIABLES = {
  hasta: 'Hasta adı soyadı',
  tarih: 'Randevu tarihi',
  saat: 'Randevu saati',
  klinik: 'Klinik adı',
  link: 'Randevu onay / erteleme bağlantısı',
} as const;
/**
 * Hastaya giden hiçbir mesajda tutar/fiyat ve hekim adı yer almaz (klinik kararı; gece hekimi gizlidir).
 * Bu yüzden {tutar} ve {hekim} değişkenleri yoktur.
 */

/** {hasta}, {tarih} … değişkenlerini doldurur; bilinmeyen değişken olduğu gibi kalır. */
export function renderMessage(body: string, vars: Partial<Record<keyof typeof MESSAGE_VARIABLES, string>>): string {
  // Eski şablonlarda kalan {hekim} hastaya gitmez.
  const clean = body.replace(/\s*\{hekim\}(\s+ile(?=\s|$))?/g, '');
  return clean.replace(/\{(\w+)\}/g, (m, k: string) => (vars as Record<string, string | undefined>)[k] ?? m);
}

/** Şablonda tanımsız değişken var mı? */
export function unknownMessageVars(body: string): string[] {
  return [...body.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !(k in MESSAGE_VARIABLES));
}

/** Şablon metninde elle yazılmış hekim adı ya da unvanı var mı? */
export function namesDoctor(body: string, doctorNames: string[]): boolean {
  const norm = (v: string) => v.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
  const text = norm(body);
  if (/(^|[^\p{L}])(dt|dr)\.?\s+\p{L}/u.test(text)) return true;
  return doctorNames.map((n) => norm(n).replace(/^(dt|dr)\.?\s*/, '')).some((n) => n.includes(' ') && text.includes(n));
}
export const NO_DOCTOR_IN_MESSAGE = 'Hastaya giden mesajda hekim adı yazılamaz.';

export const SMS_SEGMENT = 155;

export interface MessageTemplate {
  id: string;
  event: MessageEvent;
  channel: MessageChannel;
  title: string;
  body: string;
  active: boolean;
  updatedAt: string;
}
export type MessageTemplateInput = Pick<MessageTemplate, 'event' | 'channel' | 'title' | 'body' | 'active'>;

export interface ChannelSettings {
  clinicName: string;
  sms: { enabled: boolean; sender: string };
  whatsapp: { enabled: boolean; number: string };
  eposta: { enabled: boolean; from: string };
  /** Randevudan kaç saat önce hatırlatılır */
  reminderHours: number;
}
export const DEFAULT_CHANNELS: ChannelSettings = {
  clinicName: 'Dentclub',
  sms: { enabled: false, sender: 'DENTCLUB' },
  whatsapp: { enabled: false, number: '' },
  eposta: { enabled: false, from: '' },
  reminderHours: 24,
};

export const IMPORT_KINDS = { HASTA: 'Hastalar', RANDEVU: 'Randevular', PLAN: 'Tedavi planları', BAKIYE: 'Açılış bakiyeleri' } as const;
export type ImportKind = keyof typeof IMPORT_KINDS;

export interface ImportField {
  key: string;
  label: string;
  required: boolean;
  /** Başlık eşleştirmede tanınan adlar (küçük harf, Türkçe karakterli) */
  aliases: string[];
}

const HASTA_KEY: ImportField[] = [
  { key: 'tc', label: 'TC kimlik no', required: false, aliases: ['tc', 'tc no', 'tc kimlik', 'tc kimlik no', 'kimlik no', 'tckn'] },
  { key: 'telefon', label: 'Telefon', required: false, aliases: ['telefon', 'tel', 'gsm', 'cep', 'cep telefonu', 'telefon no'] },
  { key: 'adSoyad', label: 'Hasta adı soyadı', required: false, aliases: ['hasta', 'ad soyad', 'adı soyadı', 'hasta adı', 'isim'] },
];

export const IMPORT_FIELDS: Record<ImportKind, ImportField[]> = {
  HASTA: [
    { key: 'ad', label: 'Ad', required: true, aliases: ['ad', 'adı', 'isim', 'hasta adı'] },
    { key: 'soyad', label: 'Soyad', required: true, aliases: ['soyad', 'soyadı', 'soyisim'] },
    { key: 'adSoyad', label: 'Ad soyad (tek sütun)', required: false, aliases: ['ad soyad', 'adı soyadı', 'hasta', 'hasta adı soyadı'] },
    { key: 'telefon', label: 'Telefon', required: true, aliases: ['telefon', 'tel', 'gsm', 'cep', 'cep telefonu', 'telefon no'] },
    { key: 'tc', label: 'TC kimlik no', required: false, aliases: ['tc', 'tc no', 'tc kimlik', 'tc kimlik no', 'kimlik no', 'tckn'] },
    { key: 'dogumTarihi', label: 'Doğum tarihi', required: false, aliases: ['doğum tarihi', 'dogum tarihi', 'd. tarihi', 'doğum'] },
    { key: 'eposta', label: 'E-posta', required: false, aliases: ['e-posta', 'eposta', 'email', 'e-mail', 'mail'] },
    { key: 'adres', label: 'Adres', required: false, aliases: ['adres'] },
    { key: 'not', label: 'Not', required: false, aliases: ['not', 'notlar', 'açıklama', 'aciklama'] },
  ],
  RANDEVU: [
    ...HASTA_KEY,
    { key: 'hekim', label: 'Hekim', required: true, aliases: ['hekim', 'doktor', 'dt', 'diş hekimi'] },
    { key: 'tarih', label: 'Tarih', required: true, aliases: ['tarih', 'randevu tarihi', 'gün'] },
    { key: 'saat', label: 'Saat', required: true, aliases: ['saat', 'randevu saati', 'başlangıç'] },
    { key: 'sure', label: 'Süre (dk)', required: false, aliases: ['süre', 'sure', 'dakika', 'süre (dk)'] },
    { key: 'not', label: 'Not', required: false, aliases: ['not', 'işlem', 'açıklama', 'aciklama'] },
  ],
  PLAN: [
    ...HASTA_KEY,
    { key: 'hekim', label: 'Hekim', required: true, aliases: ['hekim', 'doktor', 'dt'] },
    { key: 'baslik', label: 'Plan başlığı', required: false, aliases: ['plan', 'plan adı', 'başlık', 'baslik', 'tedavi planı'] },
    { key: 'kalem', label: 'İşlem', required: true, aliases: ['işlem', 'islem', 'tedavi', 'kalem', 'hizmet'] },
    { key: 'dis', label: 'Diş no', required: false, aliases: ['diş', 'dis', 'diş no', 'dis no'] },
    { key: 'adet', label: 'Adet', required: false, aliases: ['adet', 'miktar'] },
    { key: 'tutar', label: 'Birim fiyat (TL)', required: true, aliases: ['tutar', 'fiyat', 'ücret', 'birim fiyat', 'tl'] },
    { key: 'durum', label: 'Durum (onaylandı / teklif)', required: false, aliases: ['durum', 'onay'] },
  ],
  BAKIYE: [
    ...HASTA_KEY,
    { key: 'tutar', label: 'Bakiye (TL, borç +)', required: true, aliases: ['bakiye', 'borç', 'borc', 'tutar', 'kalan'] },
    { key: 'not', label: 'Açıklama', required: false, aliases: ['açıklama', 'aciklama', 'not'] },
  ],
};

export interface ImportRowError {
  /** Dosyadaki satır no (başlık 1. satır) */
  row: number;
  message: string;
}

export interface ImportResult {
  kind: ImportKind;
  dryRun: boolean;
  total: number;
  created: number;
  skipped: number;
  errors: ImportRowError[];
  /** Randevu aktarımında aynı hekimin dolu saatine denk gelen satırlar; yine de aktarılır. */
  conflicts: ImportRowError[];
}

/** "1.250,50" / "1250.5" / "₺1.250" → kuruş. Geçersizse null. */
export function parseTlToKurus(v: string): number | null {
  let s = String(v).replace(/[₺\sTLtl]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** "31.12.2024", "31/12/2024", "2024-12-31" → "2024-12-31". */
export function parseTrDate(v: string): string | null {
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}
function iso(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** "9:30", "09.30", "0930" → "09:30". */
export function parseTime(v: string): string | null {
  const m = String(v).trim().match(/^(\d{1,2})[:.]?(\d{2})$/);
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

export interface BackupStatus {
  enabled: boolean;
  /** Yedek klasörü (yalnız yöneticiye gösterilir) */
  dir: string | null;
  hour: number;
  keep: number;
  running: boolean;
  last: { at: string; file: string; sizeBytes: number } | null;
  lastError: string | null;
  nextAt: string | null;
}

// ── Bildirimler (DENT-13) ───────────────────────────────────────

export const NOTIFICATION_KINDS = {
  HASTA_GELDI: 'Hasta geldi',
  YENI_RANDEVU: 'Yeni randevu',
  RANDEVU_IPTAL: 'Randevu iptal',
  SEANS_ONAY: 'Seans onayı bekliyor',
  ODEME_GECIKME: 'Geciken taksit',
  LAB_GECIKME: 'Geciken laboratuvar işi',
  RANDEVU_ERTELEME: 'Hasta randevuyu ertelemek istiyor',
  STOK_AZ: 'Stok minimum seviyede',
  SKT_YAKIN: 'Son kullanma tarihi',
  CIHAZ_BAKIM: 'Cihaz kalibrasyon / bakım',
  OTOKLAV_HATA: 'Başarısız otoklav çevrimi',
  RANDEVU_TALEBI: 'Online randevu talebi',
  HASTA_FORM: 'Hasta formu doldurdu',
} as const;
export type NotificationKind = keyof typeof NOTIFICATION_KINDS;

export interface NotificationView {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** Açılacak sayfa, ör. "hastalar/<id>". */
  link: string | null;
  readAt: string | null;
  createdAt: string;
}
export interface NotificationPage {
  items: NotificationView[];
  unread: number;
}

// ── Laboratuvar iş emri ve teslim takibi (DENT-15) ─────────────────────────

/** Ölçü alındı → laba gitti → geldi → (prova ↔ lab) → takıldı. Lab portalı yok; durumu asistan günceller. */
export const LAB_STATUSES = ['HAZIRLANIYOR', 'LABDA', 'GELDI', 'PROVA', 'TAKILDI', 'IPTAL'] as const;
export type LabStatus = (typeof LAB_STATUSES)[number];
export const LAB_STATUS_LABELS: Record<LabStatus, string> = {
  HAZIRLANIYOR: 'Gönderilecek', LABDA: 'Laboratuvarda', GELDI: 'Teslim alındı', PROVA: 'Provada', TAKILDI: 'Takıldı', IPTAL: 'İptal',
};
export const LAB_TRANSITIONS: Record<LabStatus, readonly LabStatus[]> = {
  HAZIRLANIYOR: ['LABDA', 'IPTAL'],
  LABDA: ['GELDI', 'IPTAL'],
  GELDI: ['PROVA', 'TAKILDI', 'LABDA', 'IPTAL'],
  PROVA: ['LABDA', 'TAKILDI', 'IPTAL'],
  TAKILDI: [],
  IPTAL: [],
};
/** Prova randevusu teslim tarihinden bu kadar gün sonra önerilir (klinik: 4–5 gün tampon). */
export const LAB_FITTING_BUFFER_DAYS = { min: 4, max: 5 } as const;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Teslim tarihine göre önerilen prova aralığı. */
export function labFittingWindow(dueDate: string): { from: string; to: string } {
  return { from: addDays(dueDate, LAB_FITTING_BUFFER_DAYS.min), to: addDays(dueDate, LAB_FITTING_BUFFER_DAYS.max) };
}
/** Laboratuvardaki iş teslim tarihini geçtiyse gecikme günü, yoksa 0. today: YYYY-MM-DD (klinik günü). */
export function labLateDays(o: { status: LabStatus; dueDate: string }, today: string): number {
  if (o.status !== 'LABDA' || o.dueDate >= today) return 0;
  return Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${o.dueDate}T12:00:00Z`)) / 86_400_000);
}

export interface LabView {
  id: string;
  name: string;
  phone: string | null;
  contact: string | null;
  note: string | null;
  active: boolean;
}
export interface LabInput {
  name: string;
  phone?: string | null;
  contact?: string | null;
  note?: string | null;
  active?: boolean;
}

export interface LabEventView {
  at: string;
  status: LabStatus;
  note: string | null;
  by: string;
}
export interface LabOrderView {
  id: string;
  /** Kurye fişindeki iş no. */
  no: number;
  patient: Named;
  doctor: Named;
  lab: Named;
  planItemId: string | null;
  workType: string;
  teeth: string | null;
  shade: string | null;
  note: string | null;
  status: LabStatus;
  sentAt: string | null;
  dueDate: string;
  deliveredAt: string | null;
  /** İşe bağlı lab maliyeti. */
  costKurus: number | null;
  /** Teslim + tampon ile önerilen prova aralığı (bitmiş/iptal işte null). */
  fitting: { from: string; to: string } | null;
  lateDays: number;
  createdBy: string;
  createdAt: string;
  events: LabEventView[];
}
export interface LabOrderInput {
  patientId: string;
  doctorId: string;
  labId: string;
  planItemId?: string | null;
  workType: string;
  teeth?: string | null;
  shade?: string | null;
  note?: string | null;
  dueDate: string;
  costKurus?: number | null;
  /** Ölçü hemen kuryeyle gidiyorsa doğrudan LABDA. */
  sendNow?: boolean;
}
export interface LabOrderUpdate {
  labId?: string;
  dueDate?: string;
  costKurus?: number | null;
  shade?: string | null;
  note?: string | null;
}
export interface LabStatusInput {
  status: LabStatus;
  note?: string | null;
  /** Laba (yeniden) gönderirken yeni teslim tarihi. */
  dueDate?: string | null;
}
export interface LabOrderQuery {
  /** acik: bitmemiş işler; geciken: teslimi geçmiş; hepsi. */
  view?: 'acik' | 'geciken' | 'hepsi';
  labId?: string;
  patientId?: string;
}

// ── Reçete (DENT-14) ─────────────────────────────────────────────────────

export const DRUG_CLASSES = {
  PENISILIN: 'Penisilin grubu antibiyotik',
  NSAII: 'NSAİİ ağrı kesici',
  ANTISEPTIK: 'Antiseptik',
  DIGER: 'Diğer',
} as const;
export type DrugClass = keyof typeof DRUG_CLASSES;

export interface DrugInfo {
  /** Reçetede yazılan ad (marka + doz + form) */
  name: string;
  active: string;
  cls: DrugClass;
}

/** Sık yazılan ilaçlar: ad önerisi ve çakışma kontrolü için. Liste dışı ilaç serbest yazılır. */
export const DRUGS: DrugInfo[] = [
  { name: 'Amoklavin 1 gr tb.', active: 'amoksisilin klavulanik asit', cls: 'PENISILIN' },
  { name: 'Augmentin 1 gr tb.', active: 'amoksisilin klavulanik asit', cls: 'PENISILIN' },
  { name: 'Largopen 1 gr tb.', active: 'amoksisilin', cls: 'PENISILIN' },
  { name: 'Cleocin 300 mg kaps.', active: 'klindamisin', cls: 'DIGER' },
  { name: 'Flagyl 500 mg tb.', active: 'metronidazol', cls: 'DIGER' },
  { name: 'Apranax Forte 550 mg tb.', active: 'naproksen', cls: 'NSAII' },
  { name: 'Arveles 25 mg tb.', active: 'deksketoprofen', cls: 'NSAII' },
  { name: 'Majezik 100 mg tb.', active: 'flurbiprofen', cls: 'NSAII' },
  { name: 'Dolorex 50 mg tb.', active: 'diklofenak', cls: 'NSAII' },
  { name: 'Parol 500 mg tb.', active: 'parasetamol', cls: 'DIGER' },
  { name: 'Klorhex gargara', active: 'klorheksidin', cls: 'ANTISEPTIK' },
];

export interface RxItem {
  /** İlaç adı, doz ve form: "Amoklavin 1 gr tb." */
  name: string;
  /** Kutu sayısı (D: I (Bir) B) */
  boxes: number;
  /** Kullanım: "2x1" */
  usage: string;
  note: string | null;
}

const trLow = (s: string) => s.toLocaleLowerCase('tr');
const firstWord = (s: string) => trLow(s).split(/\s+/)[0] ?? '';

/** Yazılan ada göre ilacı tanır (marka adı ya da etken madde). */
export function drugOf(name: string): DrugInfo | undefined {
  const n = trLow(name);
  return DRUGS.find((d) => n.includes(firstWord(d.name))) ?? DRUGS.find((d) => n.includes(firstWord(d.active)));
}

export type RxConflictKind = 'ALERJI' | 'ETKILESIM' | 'MUKERRER';
export interface RxConflict {
  item: string;
  kind: RxConflictKind;
  message: string;
}

/** Reçete–anamnez çakışmaları. Kural tek yerde: API kaydederken ve ekran aynı fonksiyonu kullanır. */
export function rxConflicts(items: Pick<RxItem, 'name'>[], a: AnamnesisData | null): RxConflict[] {
  if (!a) return [];
  const out: RxConflict[] = [];
  const other = trLow(a.allergiesOther);
  const meds = trLow(a.medications);
  for (const it of items) {
    const name = it.name.trim();
    if (!name) continue;
    const d = drugOf(name);
    const add = (kind: RxConflictKind, message: string) => out.push({ item: name, kind, message });
    if (d?.cls === 'PENISILIN' && a.allergies.includes('PENISILIN')) add('ALERJI', 'Hastanın penisilin alerjisi var');
    if (d?.cls === 'NSAII' && a.allergies.includes('NSAII')) add('ALERJI', 'Hastanın ağrı kesici / aspirin (NSAİİ) alerjisi var');
    const words = [firstWord(name), ...(d ? [firstWord(d.active)] : []), ...(d?.cls === 'PENISILIN' ? ['penisilin'] : [])].filter((w) => w.length >= 4);
    if (other && words.some((w) => other.includes(w))) add('ALERJI', `Alerji notu: ${a.allergiesOther.trim()}`);
    if (meds && words.some((w) => meds.includes(w))) add('MUKERRER', `Hasta zaten kullanıyor: ${a.medications.trim()}`);
    if (d?.cls === 'NSAII') {
      if (a.medFlags.includes('KAN_SULANDIRICI')) add('ETKILESIM', 'Kan sulandırıcı kullanıyor: NSAİİ kanama riskini artırır');
      if (a.diseases.includes('KANAMA')) add('ETKILESIM', 'Kanama-pıhtılaşma bozukluğu var');
      if (a.pregnancy === 'GEBE') add('ETKILESIM', 'Gebe: NSAİİ önerilmez');
    }
    if (d?.active === 'metronidazol' && a.alcohol !== 'YOK') add('ETKILESIM', 'Alkol kullanıyor: metronidazol ile alınmamalı');
  }
  return out;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const WORDS = ['Bir', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz', 'On'];
export const rxRoman = (n: number) => ROMAN[n - 1] ?? String(n);
/** Kutu sayısı reçete yazımıyla: "I (Bir) B" */
export const rxBoxes = (n: number) => `${rxRoman(n)} (${WORDS[n - 1] ?? n}) B`;

export interface RxTemplate {
  id: string;
  name: string;
  diagnosis: string;
  items: RxItem[];
  active: boolean;
}
export type RxTemplateInput = Omit<RxTemplate, 'id'>;

export interface PrescriptionView {
  id: string;
  /** Protokol no */
  no: number;
  patient: { id: string; name: string; nationalId: string | null; phone: string };
  doctor: { id: string; name: string };
  diagnosis: string;
  items: RxItem[];
  /** Yazıldığı anda görülen ve gerekçeyle geçilen uyarılar */
  conflicts: RxConflict[];
  overrideReason: string | null;
  smsAt: string | null;
  /** Yalnız SMS yanıtında: mesaj sağlayıcısı test modunda (MESSAGE_DRIVER=kayit), gerçek SMS gitmedi. */
  smsTest?: boolean;
  smsText: string | null;
  createdAt: string;
}

export interface PrescriptionInput {
  diagnosis: string;
  items: RxItem[];
  /** Çakışma varsa zorunlu (en az 5 karakter) */
  overrideReason?: string | null;
}

/** Hastaya giden reçete SMS'i. */
export function rxSmsText(p: Pick<PrescriptionView, 'patient' | 'items' | 'createdAt'>, clinic: string): string {
  const day = new Date(p.createdAt).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' });
  const lines = p.items.map((it, i) => `${i + 1}) ${it.name} ${it.usage}${it.note ? ` ${it.note}` : ''}`);
  return `Sayın ${p.patient.name}, ${clinic} ${day} tarihli reçeteniz: ${lines.join('; ')}. Geçmiş olsun.`;
}

// ── Ödeme ve taksit takibi (DENT-16) ────────────────────────────────────
// Uygulama ödeme almaz; yalnız klinikte alınan ödemeyi kaydeder.

export const PAYMENT_PLAN_TYPES = { PESIN: 'Peşin', TAKSIT: 'Taksit', SENET: 'Senet' } as const;
export type PaymentPlanType = keyof typeof PAYMENT_PLAN_TYPES;
export const PAYMENT_METHODS = {
  NAKIT: 'Nakit (elden)',
  KART: 'Kredi kartı',
  MAIL_ORDER: 'Mail order',
  HAVALE: 'Havale / EFT',
  SENET: 'Senet tahsilatı',
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;
/** Taksit bu kadar gün içinde vadesi gelecekse "vadesi yaklaşan" listesine girer. */
export const INSTALLMENT_UPCOMING_DAYS = 7;

export interface InstallmentInput { dueDate: string; amountKurus: number; note?: string | null }
export interface PaymentPlanInput {
  type: PaymentPlanType;
  /** Plan onayında alınan peşinat (ayrıca tahsilat olarak girilir). */
  downKurus: number;
  installments: InstallmentInput[];
  note?: string | null;
}
export interface InstallmentView {
  id: string;
  no: number;
  dueDate: string;
  amountKurus: number;
  /** Ödemeler vade sırasıyla taksitlere dağıtılır. */
  paidKurus: number;
  status: 'ODENDI' | 'KISMI' | 'BEKLIYOR' | 'GECIKTI';
  lateDays: number;
  note: string | null;
  remindedAt: string | null;
}
export interface PaymentPlanView {
  id: string;
  type: PaymentPlanType;
  downKurus: number;
  note: string | null;
  installments: InstallmentView[];
  createdAt: string;
}
export interface PaymentView {
  id: string;
  patientId: string;
  planId: string | null;
  planTitle: string | null;
  /** DENT-64: ödemenin alındığı muayene. */
  examinationId: string | null;
  /** DENT-64: tedavilere dağılım (mahsup dahil); kalan kısım avanstır. */
  allocations: PaymentAllocationView[];
  /** Tedaviye dağıtılmamış (avans) tutar; iptalde 0. */
  unallocatedKurus: number;
  amountKurus: number;
  method: PaymentMethod;
  /** Kart / mail order banka taksit sayısı (1 = tek çekim). */
  cardInstallments: number | null;
  refund: boolean;
  paidAt: string;
  note: string | null;
  by: string | null;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
}
export interface PaymentAllocationView {
  id: string;
  planId: string;
  planTitle: string;
  amountKurus: number;
  createdAt: string;
}
export interface AllocationInput {
  planId: string;
  amountKurus: number;
}
export interface PlanAccount {
  planId: string;
  examinationId: string | null;
  title: string;
  doctor: Named;
  approvedAt: string | null;
  totalKurus: number;
  paidKurus: number;
  remainingKurus: number;
  paymentPlan: PaymentPlanView | null;
}
export interface PatientAccount {
  patientId: string;
  /** Eski sistemden aktarılan açılış bakiyesi (borç +). */
  openingKurus: number;
  /** Plana bağlanmamış ödemeler (açılış bakiyesine sayılır). */
  generalPaidKurus: number;
  plans: PlanAccount[];
  totalKurus: number;
  paidKurus: number;
  remainingKurus: number;
  lateKurus: number;
  payments: PaymentView[];
  /** DENT-64: muayene bazlı hesap; ilk satır mevcut (en son) muayene. */
  exams: ExamAccount[];
  currentExamId: string | null;
  previousDebtKurus: number;
  /** Mahsup bekleyen avans toplamı. */
  advanceKurus: number;
}
export interface PaymentInput {
  planId?: string | null;
  /** Muayene; boşsa ilk dağıtılan tedavinin ya da mevcut muayene, null ise muayeneye bağlanmaz. */
  examinationId?: string | null;
  /** Ödemenin tedavilere dağılımı (planId yerine); dağıtılmayan kısım avans olur. */
  allocations?: AllocationInput[];
  amountKurus: number;
  method: PaymentMethod;
  cardInstallments?: number | null;
  refund?: boolean;
  paidAt: string;
  note?: string | null;
}
export interface DueInstallment {
  id: string;
  patient: { id: string; name: string; phone: string | null };
  doctor: Named;
  planId: string;
  planTitle: string;
  type: PaymentPlanType;
  no: number;
  count: number;
  dueDate: string;
  amountKurus: number;
  paidKurus: number;
  lateDays: number;
  remindedAt: string | null;
}
export interface PaymentOverview {
  late: DueInstallment[];
  upcoming: DueInstallment[];
  /** Gün sonu: seçilen günün tahsilatları ödeme türüne göre (iadeler düşülmüş). */
  day: string;
  dayTotals: Partial<Record<PaymentMethod, number>>;
  dayPayments: (PaymentView & { patientName: string })[];
  /** Gün kapatıldıysa sayım kaydı (DENT-22); kapalı güne ödeme girilmez, iptal edilmez. */
  closing: import('./earnings').CashClosing | null;
}

const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
const addMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
};

/** Kalan tutarı aylık eşit taksitlere böler; kuruş farkı son taksite eklenir. */
export function splitInstallments(totalKurus: number, count: number, firstDue: string): InstallmentInput[] {
  const n = Math.max(1, Math.floor(count));
  const base = Math.floor(totalKurus / n / 100) * 100;
  return Array.from({ length: n }, (_, i) => ({ dueDate: addMonths(firstDue, i), amountKurus: i === n - 1 ? totalKurus - base * (n - 1) : base }));
}

/**
 * Plana yapılan ödemeleri önce peşinata, sonra vade sırasıyla taksitlere dağıtır.
 * today: YYYY-MM-DD (klinik günü).
 */
export function allocateInstallments<T extends { dueDate: string; amountKurus: number }>(
  downKurus: number, installments: T[], paidKurus: number, today: string,
): (T & Pick<InstallmentView, 'paidKurus' | 'status' | 'lateDays'>)[] {
  let left = Math.max(0, paidKurus - downKurus);
  return [...installments]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((it) => {
      const paid = Math.min(it.amountKurus, left);
      left -= paid;
      const open = paid < it.amountKurus;
      const late = open && it.dueDate < today ? dayDiff(it.dueDate, today) : 0;
      const status = !open ? 'ODENDI' : late ? 'GECIKTI' : paid > 0 ? 'KISMI' : 'BEKLIYOR';
      return { ...it, paidKurus: paid, status, lateDays: late };
    });
}

/** Ödeme planı kuralları; hata mesajı ya da null. */
export function paymentPlanError(input: PaymentPlanInput, totalKurus: number): string | null {
  if (input.downKurus < 0 || input.downKurus > totalKurus) return 'Peşinat plan tutarını aşamaz.';
  const rest = totalKurus - input.downKurus;
  if (input.type === 'PESIN') {
    if (rest > 0 && input.installments.length !== 1) return 'Peşin ödemede tek vade olur.';
  } else if (input.installments.length < 1) return 'En az bir taksit gerekli.';
  if (input.installments.some((i) => i.amountKurus <= 0)) return 'Taksit tutarı sıfırdan büyük olmalı.';
  const sum = input.installments.reduce((n, i) => n + i.amountKurus, 0);
  if (sum !== rest) return `Taksitlerin toplamı kalan tutara (${formatKurus(rest)}) eşit olmalı.`;
  return null;
}

/** 123456 → "1.234,56 ₺" */
export function formatKurus(k: number): string {
  return `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 })} ₺`;
}
