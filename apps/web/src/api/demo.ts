/**
 * Önizleme modu (VITE_DEMO=1): API olmadan, tarayıcıda örnek verilerle çalışır.
 * İş kuralları gerçek API ile aynıdır (vardiya, çakışma, durum akışı, mükerrer hasta).
 * Bütün isimler ve kayıtlar örnektir.
 */
import {
  allocationError, buildExamAccounts, formatKurus, type AllocationInput, type PatientAccount, type PlanAccount,
  allocateInstallments,
  INSTALLMENT_UPCOMING_DAYS,
  paymentPlanError,
  splitInstallments,
  type DueInstallment,
  type PaymentOverview,
  type PaymentPlanType,
  type PaymentPlanView,
  type PaymentView,
  LAB_STATUS_LABELS,
  LAB_TRANSITIONS,
  labFittingWindow,
  labLateDays,
  type LabOrderView,
  type LabStatus,
  type LabView,
  addMonths,
  DEVICE_WARN_DAYS,
  dueState,
  EXPIRY_WARN_DAYS,
  isLowStock,
  normCode,
  suggestedOrder,
  type AutoclaveCycleView,
  type DeviceView,
  type DueState,
  type StockItemView,
  type StockLotView,
  type StockMoveType,
  type StockMoveView,
  DEFAULT_CHANNELS,
  IMPORT_FIELDS,
  parseTime,
  parseTlToKurus,
  parseTrDate,
  unknownMessageVars,
  adIssues,
  addMonthsIso,
  MARKETING_EVENTS,
  RECALL_RULES,
  renderMessage,
  type OutboundKind,
  type OutboundMessageView,
  type RecallCandidate,
  type RecallKind,
  type ReminderReply,
  type AccessLogEntry,
  type ChannelSettings,
  type MessageTemplate,
  STAGE_DELAY_DAYS,
  type DelayedTreatment,
  type NotificationView,
  type PlanProgressItem,
  type SessionView,
  type ConsentStatus,
  type ConsentTemplate,
  type PatientConsentView,
  discountOf,
  type DiscountType,
  type PlanInput,
  type PlanStatus,
  type PlanSummary,
  type PlanView,
  type PriceItem,
  type RejectReason,
  APPOINTMENT_STATUSES,
  INACTIVE_STATUSES,
  RESCHEDULE_TEMPLATE,
  RESCHEDULE_DELAY_MIN,
  namesDoctor,
  NO_DOCTOR_IN_MESSAGE,
  MOVABLE_STATUSES,
  APPOINTMENT_TRANSITIONS,
  ROLE_PERMISSIONS,
  type AppointmentStatus,
  type AppointmentView,
  type DashboardToday,
  type InstitutionView,
  type MetaView,
  type PatientDetail,
  type PatientInput,
  type PatientListItem,
  type PatientSource,
  type PatientSummary,
  type ReportSummary,
  type ReportDetail,
  percent,
  type Role,
  type StaffUser,
  type StaffUserInput,
  isDoctorRole,
  anamnesisDue,
  normPhone,
  REQUEST_PARTS,
  criticalAlerts,
  EMPTY_ANAMNESIS,
  type AnamnesisData,
  type DentalChartView,
  type ExaminationView,
  type PatientImageView,
  type ToothRecordInput,
  type ToothRecordView,
  isValidTooth,
  MATERIAL_STATUSES,
  SURFACE_STATUSES,
  IMAGE_MIME,
  IMAGE_MAX_BYTES,
  hasPermission,
  isMinor,
  isValidTc,
  PATIENT_LANGUAGES,
  visitStateOf,

  rxConflicts,
  rxSmsText,
  type PrescriptionView,
  type RxItem,
  type RxTemplate,
  computeEarning, monthRange, type CashClosing, type EarningRole, type EarningRow,
  loyaltyTier, offerSuggestions, perioSummary, pointsFromKurus, validatePerio,
  type LoyaltyOfferView, type LoyaltyView, type PerioExamView, type PerioTeeth,
} from '@dentclub/shared';
import { addDays, at, clinicDate, minutesOfDay, toMin, weekday } from '../format';

const WD = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
import { type Api, ApiError, type NewAppointment, type SessionUser } from './types';

export const DEMO_USERS: { email: string; fullName: string; role: Role; label: string }[] = [
  { email: 'bersu@demo.local', fullName: 'Dt. Bersu Leylek', role: 'YONETICI', label: 'Yönetici hekim' },
  { email: 'nazli@demo.local', fullName: 'Dt. Nazlı Alpdoğan', role: 'YONETICI', label: 'Yönetici hekim' },
  { email: 'gece@demo.local', fullName: 'Dt. Gece', role: 'GECE_HEKIMI', label: 'Gece hekimi' },
  { email: 'asistan@demo.local', fullName: 'Selin Koç', role: 'ASISTAN', label: 'Asistan' },
];

const uid = () => Math.random().toString(36).slice(2, 10);
const sleep = (ms = 150) => new Promise((r) => setTimeout(r, ms));

const units = ['Ünit 1', 'Ünit 2', 'Ünit 3'].map((name, i) => ({ id: `u${i + 1}`, name }));
const procs = [
  ['Muayene', 20], ['Dolgu', 45], ['Kanal tedavisi', 60], ['Diş taşı temizliği', 30], ['Çekim', 30],
  ['İmplant', 90], ['İmplant kontrol / dikiş alma', 20], ['Ortodonti kontrol', 20], ['Protez prova', 30], ['Acil', 30],
].map(([name, d], i) => ({ id: `p${i}`, name: name as string, defaultDurationMin: d as number }));
const P = (name: string) => procs.find((p) => p.name === name)!;

const day = (from: number, to: number, s: string, e: string) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ weekday: from + i, startsAt: s, endsAt: e }));
const doctors: MetaView['doctors'] = [
  { id: 'd1', name: 'Dt. Bersu Leylek', role: 'YONETICI', shifts: day(1, 6, '09:00', '18:00') },
  { id: 'd2', name: 'Dt. Nazlı Alpdoğan', role: 'YONETICI', shifts: day(1, 6, '09:00', '18:00') },
  { id: 'd3', name: 'Dt. Gece', role: 'GECE_HEKIMI', shifts: day(1, 7, '18:00', '00:00') },
];

/** Örnek hasta kaydı: kartın tüm alanları. */
type DemoPatient = Omit<PatientDetail, 'institution' | 'kvkk' | 'noShowCount' | 'visitState' | 'appointments' | 'alerts' | 'anamnesisDue'> & {
  noShowCount: number;
  institutionId: string | null;
  kvkk: { at: string; by: string; signature: string } | null;
};
const names = [
  'Ayşe Yılmaz', 'Mehmet Kaya', 'Zeynep Çelik', 'Ahmet Şahin', 'Elif Arslan', 'Mustafa Doğan', 'Fatma Kılıç',
  'Emre Aslan', 'Hatice Öztürk', 'Burak Yıldız', 'Merve Aydın', 'Can Polat', 'Derya Kurt', 'Oğuz Erdem',
  'Selin Güneş', 'Deniz Acar', 'Kübra Tekin', 'Serkan Uysal',
];
/** 9 haneden geçerli kontrol haneli örnek TC üretir. */
function sampleTc(seed: number): string {
  const d = String(100000000 + seed * 7919).slice(0, 9).split('').map(Number);
  d[0] = d[0] || 1;
  const d10 = ((((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10) + 10) % 10;
  const d11 = (d.reduce((a, b) => a + b, 0) + d10) % 10;
  return d.join('') + d10 + d11;
}
const institutionsDb: { id: string; name: string; note: string | null; active: boolean }[] = [
  { id: 'k1', name: 'Örnek Sigorta A.Ş.', note: 'Muayene ücretsiz, tedavide %15 indirim', active: true },
  { id: 'k2', name: 'Örnek Holding çalışanları', note: '%10 indirim, aile dahil', active: true },
  { id: 'k3', name: 'Eski anlaşma (bitti)', note: null, active: false },
];
const SOURCES: PatientSource[] = ['KAPIDAN', 'TAVSIYE', 'INSTAGRAM', 'TELEFON', 'WHATSAPP', 'WEB', 'KURUM'];
const SAMPLE_SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const patients: DemoPatient[] = names.map((n, i) => {
  const [firstName, lastName] = n.split(' ');
  const child = i === 7 || i === 15;
  const foreign = i === 12;
  return {
    id: `h${i}`, firstName, lastName,
    phone: `53${String(21000000 + i * 137731).padStart(8, '0')}`,
    nationalId: foreign ? null : sampleTc(i + 1),
    passportNo: foreign ? 'U12345678' : null,
    nationality: foreign ? 'Almanya' : null,
    preferredLanguage: foreign ? 'de' : 'tr',
    birthDate: child ? `201${i % 10}-0${(i % 9) + 1}-1${i % 10}` : `19${60 + ((i * 7) % 38)}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
    email: i % 3 === 0 ? `${firstName.toLocaleLowerCase('en').replace(/[^a-z]/g, '')}@ornek.com` : null,
    address: i % 2 === 0 ? 'Örnek Mah. Örnek Sk. No:1, İstanbul' : null,
    billingTitle: null, billingTaxNo: null, billingAddress: null,
    guardianName: child ? `${['Ali', 'Leyla'][i % 2]} ${lastName}` : null,
    guardianPhone: child ? '5320000000' : null,
    institutionId: i % 6 === 1 ? 'k1' : i === 9 ? 'k2' : null,
    source: i % 6 === 1 ? 'KURUM' : SOURCES[i % SOURCES.length],
    referredBy: SOURCES[i % SOURCES.length] === 'TAVSIYE' ? 'Ayşe Yılmaz' : null,
    note: i === 3 ? 'Penisilin alerjisi beyan etti, anamnezde işaretlenecek.' : i === 10 ? 'Diş hekimi korkusu var, sakin anlatım tercih ediyor.' : null,
    kvkk: i % 5 === 4 ? null : { at: new Date(Date.now() - (i + 3) * 86400_000).toISOString(), by: 'Selin Koç', signature: SAMPLE_SIGNATURE },
    marketingConsent: i % 3 !== 2,
    noShowCount: i === 5 ? 2 : 0,
    createdAt: new Date(Date.now() - (i + 30) * 86400_000).toISOString(),
  };
});

/** Önizleme anamnezleri: hasta başına sürümler (eskiden yeniye). */
const anamnesisDb = new Map<string, { version: number; data: AnamnesisData; critical: string[]; by: string; at: string }[]>();
const overridesDb: { patientId: string; userId: string; by: string; reason: string; at: string }[] = [];
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
function seedAnamnesis(pid: string, data: Partial<AnamnesisData>, at: string, by = 'Selin Koç') {
  const list = anamnesisDb.get(pid) ?? [];
  const d = { ...EMPTY_ANAMNESIS, ...data };
  list.push({ version: list.length + 1, data: d, critical: criticalAlerts(d), by, at });
  anamnesisDb.set(pid, list);
}
seedAnamnesis('h0', { diseases: ['HIPERTANSIYON'], medications: 'Beloc 50 mg', smoking: 'ARA_SIRA', cigarettesPerDay: 5 }, daysAgo(40));
seedAnamnesis('h1', {}, daysAgo(260));
seedAnamnesis('h3', { allergies: ['PENISILIN'] }, daysAgo(90));
seedAnamnesis('h3', { allergies: ['PENISILIN'], medFlags: ['KAN_SULANDIRICI'], medications: 'Coraspin 100 mg', diseases: ['KALP'] }, daysAgo(12), 'Dt. Bersu Leylek');
seedAnamnesis('h4', { pregnancy: 'GEBE', pregnancyWeek: 14 }, daysAgo(20));
seedAnamnesis('h6', { diseases: ['DIYABET'], medications: 'Metformin 1000 mg' }, daysAgo(70));
seedAnamnesis('h8', { infections: ['UCUK'] }, daysAgo(3));
seedAnamnesis('h9', { diseases: ['OSTEOPOROZ'], medFlags: ['BIFOSFONAT'], medications: 'Fosamax haftada 1' }, daysAgo(150));
seedAnamnesis('h11', {}, daysAgo(30));
const alertsOf = (pid: string) => anamnesisDb.get(pid)?.at(-1)?.critical ?? [];
const summary = (p: DemoPatient): PatientSummary => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, phone: p.phone, nationalId: p.nationalId, noShowCount: p.noShowCount });

interface Row { id: string; patientId: string; doctorId: string; unitId: string | null; procedureId: string | null; startsAt: string; endsAt: string; status: AppointmentStatus; isEmergency: boolean; note: string | null }
let rows: Row[] = [];

function seedDay(date: string, now: Date) {
  const plan: [string, string, string, string | null, number][] = [
    ['d1', '09:30', 'Muayene', 'u1', 0], ['d1', '10:00', 'Kanal tedavisi', 'u1', 1], ['d1', '11:15', 'Dolgu', 'u1', 2],
    ['d1', '13:30', 'İmplant', 'u1', 3], ['d1', '15:30', 'İmplant kontrol / dikiş alma', 'u1', 4], ['d1', '16:00', 'Muayene', 'u1', 5],
    ['d2', '09:00', 'Diş taşı temizliği', 'u2', 6], ['d2', '10:00', 'Ortodonti kontrol', 'u2', 7], ['d2', '10:30', 'Çekim', 'u2', 8],
    ['d2', '14:00', 'Protez prova', 'u2', 9], ['d2', '15:00', 'Dolgu', 'u2', 10], ['d2', '16:30', 'Muayene', 'u3', 11],
    ['d3', '18:30', 'Muayene', 'u3', 12], ['d3', '19:00', 'Dolgu', 'u3', 13], ['d3', '20:00', 'Kanal tedavisi', 'u3', 14],
    ['d3', '21:30', 'Diş taşı temizliği', 'u1', 15], ['d3', '22:30', 'Muayene', 'u1', 16],
  ];
  const wd = weekday(date);
  const nowMs = now.getTime();
  let gelmedi = false;
  let geldi = false;
  for (const [doctorId, time, proc, unitId, pi] of plan) {
    if (!doctors.find((d) => d.id === doctorId)!.shifts.some((s) => s.weekday === wd)) continue;
    // Örnek veride günler birbirinin aynısı olmasın
    if (date !== clinicDate() && (pi * 7 + wd * 3) % 5 === 0) continue;
    const startsAt = at(date, time);
    const endsAt = new Date(new Date(startsAt).getTime() + P(proc).defaultDurationMin * 60_000).toISOString();
    const s = new Date(startsAt).getTime();
    const e = new Date(endsAt).getTime();
    let status: AppointmentStatus = pi % 3 === 0 ? 'ONAYLANDI' : 'PLANLANDI';
    if (e <= nowMs) {
      status = !gelmedi && pi === 5 ? 'GELMEDI' : 'TAMAMLANDI';
      if (status === 'GELMEDI') gelmedi = true;
    } else if (s <= nowMs) status = 'ODADA';
    else if (!geldi && s - nowMs < 45 * 60_000) { status = 'GELDI'; geldi = true; }
    rows.push({ id: uid(), patientId: `h${pi}`, doctorId, unitId, procedureId: P(proc).id, startsAt: new Date(startsAt).toISOString(), endsAt, status, isEmergency: false, note: null });
  }
}

const seeded = new Set<string>();
function ensureDay(date: string) {
  if (seeded.has(date)) return;
  seeded.add(date);
  const today = clinicDate();
  if (date < today) return seedDay(date, new Date(at(date, '23:59')));
  if (date === today) return seedDay(date, new Date());
  if (date <= addDays(today, 7)) seedDay(date, new Date(at(date, '00:00')));
}

/** API'deki kural: çakışma her durumda reddedilir, mesai dışı onay ister. */
const rows_ = () => rows;
function checkSlot(slot: { doctorId: string; unitId: string | null; start: Date; end: Date; exceptId?: string }, allowOffShift?: boolean) {
  const live = rows.filter((r) => r.id !== slot.exceptId && !INACTIVE_STATUSES.includes(r.status) && new Date(r.startsAt) < slot.end && new Date(r.endsAt) > slot.start);
  if (live.some((r) => r.doctorId === slot.doctorId)) throw new ApiError(409, 'Hekimin bu saatte başka randevusu var.');
  if (slot.unitId && live.some((r) => r.unitId === slot.unitId)) throw new ApiError(409, 'Ünit bu saatte dolu.');
  const s = minutesOfDay(slot.start.toISOString());
  const e = s + Math.round((slot.end.getTime() - slot.start.getTime()) / 60_000);
  const day = weekday(clinicDate(slot.start));
  const inShift = doctors.find((d) => d.id === slot.doctorId)!.shifts.some((x) => x.weekday === day && toMin(x.startsAt) % 1440 <= s && toMin(x.endsAt) >= e);
  if (!inShift && !allowOffShift) throw new ApiError(400, 'Seçilen saat hekimin vardiyası dışında.', [{ field: 'offShift', message: 'Mesai dışı randevu onay gerektirir.' }]);
}

function view(r: Row): AppointmentView {
  const p = patients.find((x) => x.id === r.patientId)!;
  const d = doctors.find((x) => x.id === r.doctorId)!;
  const u = units.find((x) => x.id === r.unitId);
  const pr = procs.find((x) => x.id === r.procedureId);
  return {
    id: r.id, startsAt: r.startsAt, endsAt: r.endsAt, status: r.status, isEmergency: r.isEmergency, note: r.note,
    patient: { id: p.id, name: `${p.firstName} ${p.lastName}`, phone: p.phone, noShowCount: p.noShowCount, alerts: alertsOf(p.id) },
    doctor: { id: d.id, name: d.name },
    unit: u ? { id: u.id, name: u.name } : null,
    procedure: pr ? { id: pr.id, name: pr.name } : null,
  };
}

let session: SessionUser | null = null;

// ── Muayene, şema, görüntüler (önizleme) ──────────────────────────────────
type DemoRecord = ToothRecordView & { patientId: string };
const toothDb: DemoRecord[] = [];
const examDb: (Omit<ExaminationView, 'records'> & { patientId: string })[] = [];
const imageDb: (PatientImageView & { patientId: string; url: string })[] = [];

/** Örnek röntgen görseli (gerçek değildir): gri tonlu, diş sırası çizimi. */
function sampleXray(label: string, wide: boolean, seed: number): string {
  const w = wide ? 960 : 480;
  const h = wide ? 420 : 600;
  const teeth = wide ? 16 : 3;
  const tw = (w - 120) / teeth;
  let g = '';
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < teeth; i++) {
      const x = 60 + i * tw + 4;
      const y = row === 0 ? h * 0.12 : h * 0.54;
      const th = h * 0.32 + ((i * 7 + seed) % 5) * 4;
      const bright = 150 + ((i * 13 + seed * 3) % 60);
      const filled = (i + seed + row) % 6 === 0;
      g += `<rect x="${x}" y="${row === 0 ? y : y}" width="${tw - 8}" height="${th}" rx="${tw / 3}" fill="rgb(${bright},${bright},${bright})" opacity="0.85"/>`;
      if (filled) g += `<rect x="${x + tw * 0.2}" y="${row === 0 ? y + th * 0.62 : y + th * 0.08}" width="${tw * 0.45}" height="${th * 0.22}" rx="4" fill="#fff"/>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><radialGradient id="v" cx="50%" cy="50%" r="70%"><stop offset="0" stop-color="#3a3a3a"/><stop offset="1" stop-color="#070707"/></radialGradient>
<filter id="b"><feGaussianBlur stdDeviation="${wide ? 2.2 : 1.6}"/></filter></defs>
<rect width="100%" height="100%" fill="url(#v)"/><g filter="url(#b)">${g}</g>
<text x="24" y="${h - 22}" fill="#bbb" font-family="sans-serif" font-size="18">${label} · ÖRNEK GÖRÜNTÜ</text></svg>`;
  return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
}

function seedDental() {
  const add = (patientId: string, tooth: number, kind: 'MEVCUT' | 'PLAN', status: ToothRecordView['status'], extra: Partial<ToothRecordView> = {}, by = 'Dt. Bersu Leylek', ago = 30, examinationId: string | null = null) =>
    toothDb.push({ id: uid(), patientId, tooth, kind, status, surfaces: [], material: null, note: null, examinationId, by, at: daysAgo(ago), closedAt: null, ...extra });
  const e1 = { id: uid(), patientId: 'h3', at: daysAgo(12), doctor: { id: 'd1', name: 'Dt. Bersu Leylek' }, complaint: 'Sol alt azı dişinde soğuğa hassasiyet', findings: '36 distal derin çürük, 46 eski amalgam dolgu kenar sızıntısı. 18 ve 28 gömülü.', note: 'Kan sulandırıcı kullanıyor: çekim gerekirse hekimiyle görüşülecek.' };
  examDb.push(e1);
  add('h3', 36, 'MEVCUT', 'CURUK', { surfaces: ['O', 'D'] }, undefined, 12, e1.id);
  add('h3', 36, 'PLAN', 'KANAL', {}, undefined, 12, e1.id);
  add('h3', 36, 'PLAN', 'KRON', {}, undefined, 12, e1.id);
  add('h3', 46, 'MEVCUT', 'DOLGU', { surfaces: ['O'], material: 'Amalgam (eski)' }, undefined, 12, e1.id);
  add('h3', 46, 'PLAN', 'DOLGU', { surfaces: ['O'], note: 'Kompozit ile yenilenecek' }, undefined, 12, e1.id);
  add('h3', 26, 'MEVCUT', 'KANAL', { material: 'AH Plus + gütaperka' }, 'Dt. Nazlı Alpdoğan', 400);
  add('h3', 26, 'MEVCUT', 'KRON', { material: 'Zirkonyum' }, 'Dt. Nazlı Alpdoğan', 380);
  add('h3', 18, 'MEVCUT', 'EKSIK');
  add('h3', 28, 'MEVCUT', 'EKSIK');
  add('h3', 11, 'MEVCUT', 'DOLGU', { surfaces: ['M'], material: '3M Filtek Z550' }, 'Dt. Bersu Leylek', 200);
  // kapatılmış eski kayıt: geçmişte görünür
  add('h3', 11, 'MEVCUT', 'CURUK', { surfaces: ['M'], closedAt: daysAgo(200) }, 'Dt. Bersu Leylek', 210);
  add('h0', 16, 'MEVCUT', 'DOLGU', { surfaces: ['O'], material: 'GC Essentia' }, 'Dt. Nazlı Alpdoğan', 90);
  add('h0', 47, 'PLAN', 'IMPLANT', {}, 'Dt. Nazlı Alpdoğan', 20);
  add('h0', 47, 'MEVCUT', 'EKSIK', {}, 'Dt. Nazlı Alpdoğan', 20);
  add('h7', 74, 'MEVCUT', 'CURUK', { surfaces: ['O'] }, 'Dt. Bersu Leylek', 5);
  add('h7', 74, 'PLAN', 'DOLGU', { surfaces: ['O'] }, 'Dt. Bersu Leylek', 5);
  const img = (patientId: string, kind: PatientImageView['kind'], source: PatientImageView['source'], teeth: number[], ago: number, seed: number, note: string | null = null) =>
    imageDb.push({ id: uid(), patientId, kind, source, teeth, takenAt: daysAgo(ago).slice(0, 10), note, mime: 'image/svg+xml', bytes: 0, by: 'Selin Koç', createdAt: daysAgo(ago), url: sampleXray(kind === 'PANORAMIK' ? 'PANORAMİK' : `PERİAPİKAL ${teeth.join(', ')}`, kind === 'PANORAMIK', seed) });
  img('h3', 'PANORAMIK', 'MYRAY_X6', [], 400, 1, 'İlk muayene');
  img('h3', 'PANORAMIK', 'MYRAY_X6', [], 12, 4);
  img('h3', 'PERIAPIKAL', 'WOODPECKER', [36], 12, 2, 'Distal çürük derin');
  img('h3', 'PERIAPIKAL', 'WOODPECKER', [36], 90, 3);
  img('h0', 'PANORAMIK', 'MYRAY_X6', [], 20, 5);
}
seedDental();

const records = (where: (r: DemoRecord) => boolean) => toothDb.filter(where).map(({ patientId: _p, ...r }) => r);
const requireDoctor = () => {
  if (!session || !hasPermission(session.role, 'seans:onayla')) throw new ApiError(403, 'Bu işlem için yetkiniz yok.');
};
function checkRecord(r: ToothRecordInput, i: number | null) {
  const path = (f: string) => (i === null ? f : `records.${i}.${f}`);
  if (!isValidTooth(r.tooth)) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: path('tooth'), message: 'Geçersiz FDI diş numarası (kalıcı 11–48, süt 51–85)' }]);
  return {
    ...r,
    surfaces: SURFACE_STATUSES.includes(r.status) ? [...new Set(r.surfaces ?? [])] : [],
    material: MATERIAL_STATUSES.includes(r.status) ? r.material?.trim() || null : null,
    note: r.note?.trim() || null,
  };
}

function blankPatient(p: Partial<DemoPatient> & Pick<DemoPatient, 'firstName' | 'lastName' | 'phone' | 'source'>): DemoPatient {
  return {
    id: uid(), nationalId: null, passportNo: null, nationality: null, preferredLanguage: 'tr', birthDate: null, email: null,
    address: null, billingTitle: null, billingTaxNo: null, billingAddress: null, guardianName: null, guardianPhone: null,
    institutionId: null, referredBy: null, note: null, kvkk: null, marketingConsent: false, noShowCount: 0,
    createdAt: new Date().toISOString(), ...p,
  };
}

const digitsPhone = (v: string | null | undefined) => (v ? v.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '') : null);
const clean = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

/** Gerçek API'deki patientSchema kurallarının aynısı. */
function validatePatient(input: PatientInput): { value: Omit<DemoPatient, 'id' | 'kvkk' | 'marketingConsent' | 'noShowCount' | 'createdAt'>; fields: { field: string; message: string }[] } {
  const f: { field: string; message: string }[] = [];
  const v = {
    firstName: input.firstName.trim(), lastName: input.lastName.trim(),
    nationalId: clean(input.nationalId), passportNo: clean(input.passportNo), nationality: clean(input.nationality),
    preferredLanguage: input.preferredLanguage || 'tr', birthDate: clean(input.birthDate), phone: digitsPhone(input.phone) ?? '',
    email: clean(input.email), address: clean(input.address), billingTitle: clean(input.billingTitle),
    billingTaxNo: clean(input.billingTaxNo), billingAddress: clean(input.billingAddress), guardianName: clean(input.guardianName),
    guardianPhone: digitsPhone(input.guardianPhone), institutionId: input.institutionId || null, source: input.source,
    referredBy: clean(input.referredBy), note: clean(input.note),
  };
  if (!v.firstName) f.push({ field: 'firstName', message: 'Ad gerekli' });
  if (!v.lastName) f.push({ field: 'lastName', message: 'Soyad gerekli' });
  if (v.phone.length !== 10) f.push({ field: 'phone', message: 'Telefon 10 haneli olmalı (5XX XXX XX XX)' });
  if (v.nationalId && !isValidTc(v.nationalId)) f.push({ field: 'nationalId', message: 'TC kimlik no geçersiz' });
  if (!input.foreign && !v.nationalId) f.push({ field: 'nationalId', message: 'TC kimlik no gerekli' });
  if (!(v.preferredLanguage in PATIENT_LANGUAGES)) f.push({ field: 'preferredLanguage', message: 'Dil seçimi geçersiz' });
  if (v.birthDate && (!/^\d{4}-\d{2}-\d{2}$/.test(v.birthDate) || new Date(v.birthDate) > new Date())) f.push({ field: 'birthDate', message: 'Doğum tarihi geçersiz' });
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) f.push({ field: 'email', message: 'E-posta geçersiz' });
  if (v.billingTaxNo && !/^\d{10,11}$/.test(v.billingTaxNo)) f.push({ field: 'billingTaxNo', message: 'Vergi/TC no 10 ya da 11 haneli olmalı' });
  if (v.guardianPhone && v.guardianPhone.length !== 10) f.push({ field: 'guardianPhone', message: 'Veli telefonu 10 haneli olmalı' });
  if (!v.source) f.push({ field: 'source', message: 'Hastanın kliniği nereden duyduğu seçilmeli' });
  if (isMinor(v.birthDate)) {
    if (!v.guardianName) f.push({ field: 'guardianName', message: '18 yaş altı hastada veli adı gerekli' });
    if (!v.guardianPhone) f.push({ field: 'guardianPhone', message: '18 yaş altı hastada veli telefonu gerekli' });
  }
  return { value: v, fields: f };
}


/** Önizlemede personel listesi: hekimler (vardiyalarıyla) + asistan. */
const staff: (StaffUser & { password: string })[] = [
  ...doctors.map((d, i) => ({
    id: d.id, fullName: d.name, email: DEMO_USERS[i].email, phone: null, role: d.role, active: true,
    shifts: d.shifts, createdAt: '2026-12-01T09:00:00.000Z', password: 'demo',
  })),
  { id: 'a1', fullName: 'Selin Koç', email: 'asistan@demo.local', phone: '5320000001', role: 'ASISTAN', active: true, shifts: [], createdAt: '2026-12-01T09:00:00.000Z', password: 'demo' },
];
const pub = ({ password: _p, ...u }: (typeof staff)[number]): StaffUser => ({ ...u, shifts: [...u.shifts] });

function validateUser(input: StaffUserInput, isNew: boolean) {
  const f: { field: string; message: string }[] = [];
  const email = input.email.trim().toLowerCase();
  const ph = digitsPhone(input.phone);
  if (input.fullName.trim().length < 3) f.push({ field: 'fullName', message: 'Ad soyad gerekli' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) f.push({ field: 'email', message: 'E-posta geçersiz' });
  if (ph && ph.length !== 10) f.push({ field: 'phone', message: 'Telefon 10 haneli olmalı' });
  if (!input.role) f.push({ field: 'role', message: 'Rol seçilmeli' });
  if (isNew && (input.password ?? '').length < 8) f.push({ field: 'password', message: 'Şifre en az 8 karakter olmalı' });
  const m = (t: string) => (t === '00:00' ? 1440 : toMin(t));
  const sh = [...input.shifts].sort((a, b) => a.weekday - b.weekday || m(a.startsAt) - m(b.startsAt));
  if (sh.some((s) => m(s.endsAt) <= m(s.startsAt))) f.push({ field: 'shifts', message: 'Vardiya bitişi başlangıçtan sonra olmalı' });
  if (sh.some((s, i) => i > 0 && s.weekday === sh[i - 1].weekday && m(s.startsAt) < m(sh[i - 1].endsAt))) f.push({ field: 'shifts', message: 'Aynı gün içinde vardiyalar çakışıyor' });
  if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
  return { email, phone: ph };
}

function syncDoctor(u: StaffUser) {
  const i = doctors.findIndex((d) => d.id === u.id);
  if (isDoctorRole(u.role) && u.active && u.shifts.length) {
    const d = { id: u.id, name: u.fullName, role: u.role as 'YONETICI' | 'HEKIM' | 'GECE_HEKIMI', shifts: u.shifts };
    if (i >= 0) doctors[i] = d;
    else doctors.push(d);
  } else if (i >= 0) doctors.splice(i, 1);
}

const assertAdmin = () => {
  if (!session || !hasPermission(session.role, 'ayar:yonet')) throw new ApiError(403, 'Bu işlem için yetkiniz yok.');
};

const canInst = () => !!session && hasPermission(session.role, 'kurum:oku');

function todayStates(patientId: string) {
  const today = clinicDate();
  ensureDay(today);
  return rows.filter((r) => r.patientId === patientId && clinicDate(new Date(r.startsAt)) === today).map((r) => r.status);
}

function detailOf(p: DemoPatient): PatientDetail {
  for (let i = -21; i <= 7; i++) ensureDay(addDays(clinicDate(), i));
  const inst = institutionsDb.find((k) => k.id === p.institutionId);
  const { institutionId: _i, kvkk, ...rest } = p;
  return {
    ...rest,
    institution: canInst() && inst ? { id: inst.id, name: inst.name } : null,
    kvkk: kvkk ? { at: kvkk.at, by: kvkk.by, hasSignature: true } : null,
    visitState: visitStateOf(todayStates(p.id)),
    alerts: alertsOf(p.id),
    anamnesisDue: anamnesisDue(anamnesisDb.get(p.id)?.at(-1)?.at ?? null),
    appointments: rows.filter((r) => r.patientId === p.id).sort((a, b) => b.startsAt.localeCompare(a.startsAt)).slice(0, 50).map(view),
  };
}


function anamnesisView(pid: string) {
  findPatient(pid);
  const list = anamnesisDb.get(pid) ?? [];
  const head = list.at(-1);
  const today = clinicDate();
  const ov = overridesDb.filter((o) => o.patientId === pid && o.userId === session?.id && clinicDate(new Date(o.at)) === today).at(-1);
  return {
    current: head ? { ...head } : null,
    history: [...list].reverse().map(({ data: _d, ...h }) => h),
    due: anamnesisDue(head?.at ?? null),
    overriddenToday: ov ? { by: ov.by, reason: ov.reason, at: ov.at } : null,
  };
}

function findPatient(id: string) {
  const p = patients.find((x) => x.id === id);
  if (!p) throw new ApiError(404, 'Hasta bulunamadı.');
  return p;
}

function assertUniqueId(v: { nationalId: string | null; passportNo: string | null }, exceptId?: string) {
  const dupe = patients.find((p) => p.id !== exceptId && ((v.nationalId && p.nationalId === v.nationalId) || (v.passportNo && p.passportNo === v.passportNo)));
  if (dupe) throw new ApiError(409, 'Bu kimlik numarasıyla kayıtlı bir hasta var.', [], summary(dupe));
}


// ── Tedavi planı (DENT-9): API kurallarının aynası ─────────────────────
const priceDb: PriceItem[] = [
  ['Muayene', 'Genel', 100000, false], ['Panoramik röntgen', 'Genel', 75000, false], ['Diş taşı temizliği', 'Periodontoloji', 200000, false],
  ['Kompozit dolgu', 'Restoratif', 250000, true], ['Kanal tedavisi', 'Endodonti', 600000, true], ['Çekim', 'Cerrahi', 150000, true],
  ['Gömülü diş çekimi', 'Cerrahi', 500000, true], ['İmplant', 'İmplant', 2500000, true], ['Zirkonyum kron', 'Protez', 900000, true],
  ['Metal destekli porselen kron', 'Protez', 550000, true], ['Şeffaf plak ortodonti', 'Ortodonti', 6000000, false], ['Ofis tipi beyazlatma', 'Estetik', 400000, false],
].map(([name, category, priceKurus, perTooth], i) => ({ id: `f${i}`, name: name as string, category: category as string, priceKurus: priceKurus as number, perTooth: perTooth as boolean, active: true }));

type DemoPlan = Omit<PlanView, 'versions' | 'options' | 'patient' | 'doctor'> & { patientId: string; doctorId: string; examinationId?: string | null; options: Omit<PlanView['options'][number], 'subtotalKurus' | 'discountKurus' | 'totalKurus'>[] };
const planDb: DemoPlan[] = [];
const can = (perm: Parameters<typeof hasPermission>[1]) => !!session && hasPermission(session.role, perm);
const needPerm = (perm: Parameters<typeof hasPermission>[1]) => {
  if (!can(perm)) throw new ApiError(403, 'Bu işlem için yetkiniz yok.');
};
function planView(p: DemoPlan): PlanView {
  const pt = findPatient(p.patientId);
  const doc = staff.find((u) => u.id === p.doctorId);
  const { patientId: _p, doctorId: _d, ...rest } = p;
  return {
    ...rest,
    patient: { id: pt.id, name: `${pt.firstName} ${pt.lastName}` },
    doctor: { id: p.doctorId, name: doc?.fullName ?? '' },
    options: p.options.map((o) => {
      const items = [...o.items].sort((a, b) => a.stage - b.stage);
      const sub = items.reduce((n, i) => n + i.unitKurus * i.qty, 0);
      const disc = discountOf(sub, p.discountType, p.discountValue);
      return { ...o, items, subtotalKurus: sub, discountKurus: disc, totalKurus: sub - disc };
    }),
    versions: planDb.filter((x) => x.rootId === p.rootId).sort((a, b) => b.version - a.version).map((x) => ({ id: x.id, version: x.version, status: x.status, createdAt: x.createdAt })),
  };
}
function planSummary(p: DemoPlan): PlanSummary {
  const v = planView(p);
  const pick = v.options.find((o) => o.id === p.chosenOptionId) ?? [...v.options].sort((a, b) => a.totalKurus - b.totalKurus)[0];
  return { id: p.id, patient: v.patient, doctor: v.doctor, title: p.title, status: p.status, version: p.version, optionCount: p.options.length, totalKurus: pick?.totalKurus ?? 0, rejectReason: p.rejectReason, updatedAt: p.updatedAt };
}
function findPlan(id: string) {
  const p = planDb.find((x) => x.id === id);
  if (!p) throw new ApiError(404, 'Plan bulunamadı.');
  return p;
}
function buildOptions(input: PlanInput, old: Map<string, number>) {
  const f: { field: string; message: string }[] = [];
  if (input.title.trim().length < 2) f.push({ field: 'title', message: 'Plan başlığı gerekli' });
  if (!input.options.length) f.push({ field: 'options', message: 'En az bir seçenek olmalı' });
  if (input.discountType === 'YUZDE' && input.discountValue > 100) f.push({ field: 'discountValue', message: 'Yüzde 100’ü geçemez' });
  const opts = input.options.map((o, oi) => {
    if (o.title.trim().length < 2) f.push({ field: `options.${oi}.title`, message: 'Seçenek adı gerekli' });
    if (!o.items.length) f.push({ field: `options.${oi}.items`, message: 'Seçenekte en az bir kalem olmalı' });
    return {
      id: uid(), label: o.label, title: o.title.trim(),
      items: o.items.map((it, ii) => {
        const pi = priceDb.find((x) => x.id === it.priceItemId);
        if (!pi) throw new ApiError(400, 'Fiyat listesinde olmayan bir işlem seçildi.');
        if (!pi.active && !old.has(pi.id)) throw new ApiError(400, `"${pi.name}" artık listede aktif değil.`);
        if (it.tooth != null && !isValidTooth(it.tooth)) f.push({ field: `options.${oi}.items.${ii}.tooth`, message: 'Geçersiz FDI diş numarası' });
        if (pi.perTooth && it.tooth == null) throw new ApiError(400, `"${pi.name}" için diş seçilmeli.`);
        const list = old.get(pi.id) ?? pi.priceKurus;
        if (it.unitKurus !== undefined && it.unitKurus !== list && !can('plan:indirim')) throw new ApiError(403, 'Kalem fiyatını yalnız yönetici hekim değiştirebilir.');
        return { id: uid(), tooth: it.tooth ?? null, priceItemId: pi.id, name: pi.name, unitKurus: it.unitKurus ?? list, qty: pi.perTooth ? 1 : it.qty ?? 1, stage: it.stage ?? 1, sessions: it.sessions ?? 1, note: it.note?.trim() || null };
      }),
    };
  });
  if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
  return opts;
}
function assertDiscount(input: PlanInput, cur: { discountType: DiscountType; discountValue: number } | null) {
  const changed = cur ? cur.discountType !== input.discountType || cur.discountValue !== input.discountValue : input.discountType !== 'YOK' && input.discountValue > 0;
  if (changed && !can('plan:indirim')) throw new ApiError(403, 'İndirimi yalnız yönetici hekim belirleyebilir.');
}
function seedPlans() {
  const mk = (patientId: string, title: string, status: PlanStatus, ago: number, options: PlanInput['options'], extra: Partial<DemoPlan> = {}) => {
    const id = uid();
    const prev = session;
    session = { id: 'd1', fullName: 'Dt. Bersu Leylek', role: 'YONETICI', permissions: ROLE_PERMISSIONS.YONETICI };
    const opts = buildOptions({ title, options, discountType: 'YOK', discountValue: 0 }, new Map());
    session = prev;
    const p: DemoPlan = { id, rootId: id, version: 1, patientId, doctorId: 'd1', title, status, discountType: 'YOK', discountValue: 0, discountNote: null, options: opts, chosenOptionId: null, rejectReason: null, rejectNote: null, decidedAt: null, decidedBy: null, createdAt: daysAgo(ago), updatedAt: daysAgo(ago), ...extra };
    planDb.push(p);
    return p;
  };
  const F = (n: string) => priceDb.find((x) => x.name === n)!.id;
  mk('h3', '36 kanal + kron, 46 dolgu yenileme', 'TEKLIF', 11, [
    { label: 'A', title: 'Zirkonyum kron', items: [{ tooth: 36, priceItemId: F('Kanal tedavisi'), stage: 1, sessions: 2 }, { tooth: 36, priceItemId: F('Zirkonyum kron'), stage: 2, sessions: 2 }, { tooth: 46, priceItemId: F('Kompozit dolgu'), stage: 1 }] },
    { label: 'B', title: 'Metal destekli kron', items: [{ tooth: 36, priceItemId: F('Kanal tedavisi'), stage: 1, sessions: 2 }, { tooth: 36, priceItemId: F('Metal destekli porselen kron'), stage: 2, sessions: 2 }, { tooth: 46, priceItemId: F('Kompozit dolgu'), stage: 1 }] },
  ]);
  const ok = mk('h0', '47 implant', 'ONAYLANDI', 18, [{ label: 'A', title: 'İmplant', items: [{ tooth: 47, priceItemId: F('İmplant'), stage: 1, sessions: 3 }, { tooth: 47, priceItemId: F('Zirkonyum kron'), stage: 2, sessions: 2 }] }]);
  Object.assign(ok, { chosenOptionId: ok.options[0].id, decidedAt: daysAgo(16), decidedBy: 'Dt. Nazlı Alpdoğan', discountType: 'YUZDE', discountValue: 5, discountNote: 'Peşin ödeme' });
  mk('h5', 'Şeffaf plak tedavisi', 'REDDEDILDI', 25, [{ label: 'A', title: 'Şeffaf plak', items: [{ priceItemId: F('Şeffaf plak ortodonti') }] }], { rejectReason: 'FIYAT', rejectNote: 'Kampanya olursa dönecek', decidedAt: daysAgo(24), decidedBy: 'Dt. Bersu Leylek' });
  mk('h9', 'Diş taşı + beyazlatma', 'REDDEDILDI', 40, [{ label: 'A', title: 'Temizlik ve beyazlatma', items: [{ priceItemId: F('Diş taşı temizliği') }, { priceItemId: F('Ofis tipi beyazlatma'), stage: 2 }] }], { rejectReason: 'FIYAT', rejectNote: null, decidedAt: daysAgo(39), decidedBy: 'Dt. Nazlı Alpdoğan' });
}

// ── Onam (DENT-10) ─────────────────────────────────────────────────────
const ORNEK = 'ÖRNEK METİN — kliniğin onaylı metniyle değiştirilmelidir.\n\n';
const PF = (...names: string[]) => priceDb.filter((p) => names.includes(p.name)).map((p) => p.id);
const tplDb: ConsentTemplate[] = [
  { id: 't0', kind: 'GENEL', title: 'Genel bilgilendirme ve onam (TDB)', version: 1, active: true, priceItemIds: [], aftercare: null,
    body: ORNEK + 'Muayene, röntgen ve tedavilerim hakkında hekimim tarafından bilgilendirildim. Tedavinin amacı, olası riskleri, alternatifleri ve tedavi yapılmazsa doğabilecek sonuçlar anlatıldı. Sorularım yanıtlandı. Sağlık bilgilerimi eksiksiz ve doğru verdiğimi, değişiklik olursa bildireceğimi beyan ederim.' },
  { id: 't1', kind: 'ISLEM', title: 'Kanal tedavisi onamı', version: 1, active: true, priceItemIds: PF('Kanal tedavisi'),
    body: ORNEK + 'Kanal tedavisinin birden fazla seans sürebileceği, tedavi sonrası birkaç gün hassasiyet olabileceği, nadiren tedavinin tekrarlanması ya da dişin çekilmesi gerekebileceği anlatıldı.',
    aftercare: 'Uyuşukluk geçene kadar yemek yemeyin. Geçici dolgu varsa o taraftan sert gıda çiğnemeyin. Şişlik ya da şiddetli ağrı olursa kliniği arayın.' },
  { id: 't2', kind: 'ISLEM', title: 'Diş çekimi onamı', version: 1, active: true, priceItemIds: PF('Çekim', 'Gömülü diş çekimi'),
    body: ORNEK + 'Diş çekimi sonrası kanama, şişlik, ağrı ve nadiren kuru soket olabileceği anlatıldı. Kan sulandırıcı ilaç kullanımımı hekimime bildirdim.',
    aftercare: 'Tamponu 30 dakika ısırın. İlk 24 saat tükürmeyin, gargara yapmayın, sigara içmeyin. Soğuk kompres uygulayın.' },
  { id: 't3', kind: 'ISLEM', title: 'İmplant cerrahisi onamı', version: 1, active: true, priceItemIds: PF('İmplant'),
    body: ORNEK + 'İmplant cerrahisinin aşamaları, iyileşme süresi, implantın kemikle kaynaşmama olasılığı ve sigaranın başarıyı düşürdüğü anlatıldı.',
    aftercare: 'İlk gün soğuk kompres uygulayın, ağzınızı çalkalamayın. Dikiş alımı için kontrol randevunuza gelin.' },
  { id: 't4', kind: 'ISLEM', title: 'Kron / köprü onamı', version: 1, active: true, priceItemIds: PF('Zirkonyum kron', 'Metal destekli porselen kron'),
    body: ORNEK + 'Kron/köprü için dişlerin küçültüleceği, geçici kron kullanılacağı, ileride hassasiyet ya da kanal tedavisi gerekebileceği anlatıldı.',
    aftercare: 'Geçici kronla yapışkan ve sert gıdalardan kaçının. İlk günlerde hafif hassasiyet normaldir.' },
];
type DemoConsent = PatientConsentView & { patientId: string; signature: string; keys: string[] };
const consentDb: DemoConsent[] = [];
const ckey = (pid: string | null, tooth: number | null) => `${pid}:${tooth ?? ''}`;
function consentStatusOf(pid: string): ConsentStatus {
  const done = new Set(consentDb.filter((c) => c.patientId === pid).flatMap((c) => c.keys));
  const tplOf = (id: string | null) => (id ? tplDb.find((t) => t.kind === 'ISLEM' && t.active && t.priceItemIds.includes(id)) : undefined);
  const missing = planDb
    .filter((p) => p.patientId === pid && p.status === 'ONAYLANDI')
    .flatMap((p) => (p.options.find((o) => o.id === p.chosenOptionId)?.items ?? []).map((i) => ({ i, planId: p.id })))
    .filter(({ i }) => tplOf(i.priceItemId) && !done.has(ckey(i.priceItemId, i.tooth)))
    .map(({ i, planId }) => {
      const t = tplOf(i.priceItemId)!;
      return { planItemId: i.id, planId, tooth: i.tooth, name: i.name, templateId: t.id, templateTitle: t.title };
    });
  return { general: consentDb.some((c) => c.patientId === pid && c.kind === 'GENEL'), missing };
}

// ── Seans (DENT-11) ────────────────────────────────────────────────────
const sessionDb: SessionView[] = [];
function progressOf(pid?: string): (PlanProgressItem & { patientId: string; decidedAt: string | null })[] {
  const allItems = planDb.flatMap((p) => p.options.flatMap((o) => o.items.map((i) => ({ i, p }))));
  return planDb
    .filter((p) => p.status === 'ONAYLANDI' && (!pid || p.patientId === pid))
    .flatMap((p) => (p.options.find((o) => o.id === p.chosenOptionId)?.items ?? []).map((i) => {
      const twins = new Set(allItems.filter((x) => x.p.rootId === p.rootId && (x.i.priceItemId ?? x.i.name) === (i.priceItemId ?? i.name) && x.i.tooth === i.tooth).map((x) => x.i.id));
      const done = sessionDb.filter((s) => s.status === 'ONAYLANDI').flatMap((s) => s.items.filter((x) => twins.has(x.planItemId)).map((x) => ({ ...x, date: s.date })));
      return {
        planItemId: i.id, planId: p.id, planTitle: p.title, tooth: i.tooth, name: i.name, stage: i.stage, sessionsPlanned: i.sessions,
        sessionsDone: done.length, completed: done.some((x) => x.completed), lastAt: done.map((x) => x.date).sort().at(-1) ?? null,
        patientId: p.patientId, decidedAt: p.decidedAt,
      };
    }))
    .sort((a, b) => a.planTitle.localeCompare(b.planTitle, 'tr') || a.stage - b.stage);
}
function delaysOf(pid?: string): DelayedTreatment[] {
  const items = progressOf(pid);
  const out: DelayedTreatment[] = [];
  for (const planId of new Set(items.map((i) => i.planId))) {
    const its = items.filter((i) => i.planId === planId);
    if (new Set(its.map((i) => i.stage)).size < 2) continue;
    const open = its.filter((i) => !i.completed);
    if (!open.length) continue;
    const stage = Math.min(...open.map((i) => i.stage));
    const last = its.map((i) => i.lastAt).filter(Boolean).sort().at(-1) ?? null;
    const since = last ? new Date(`${last}T00:00:00+03:00`).getTime() : new Date(its[0].decidedAt ?? Date.now()).getTime();
    const days = Math.floor((Date.now() - since) / 86400_000);
    if (days < STAGE_DELAY_DAYS) continue;
    const pt = findPatient(its[0].patientId);
    out.push({ patient: { id: pt.id, name: `${pt.firstName} ${pt.lastName}`, phone: pt.phone }, planId, planTitle: its[0].planTitle, stage, nextItems: open.filter((i) => i.stage === stage).map((i) => `${i.tooth ?? ''} ${i.name}`.trim()), lastAt: last, days });
  }
  return out.sort((a, b) => b.days - a.days);
}
const hideNote = (s: SessionView): SessionView => {
  if (can('memnuniyet:oku')) return { ...s, items: s.items.map((i) => ({ ...i })) };
  const { satisfactionNote: _n, ...rest } = s;
  return { ...rest, items: s.items.map((i) => ({ ...i })) };
};

// ── Ayarlar (DENT-12): API kurallarının aynası ────────────────────────
const LOG_ACTIONS = ['hasta:goruntule', 'hasta:goruntule', 'randevu:listele', 'plan:goruntule', 'anamnez:surum-goruntule', 'dis:goruntule', 'onam:imzala', 'seans:ekle', 'goruntu:ac', 'hasta:guncelle'];
let logDb: AccessLogEntry[] | null = null;
function demoLogs(): AccessLogEntry[] {
  if (!logDb) {
    logDb = Array.from({ length: 140 }, (_, i) => {
      const u = staff[i % staff.length];
      const p = patients[(i * 7) % patients.length];
      const action = LOG_ACTIONS[(i * 3) % LOG_ACTIONS.length];
      return { id: `l${i}`, at: new Date(Date.now() - i * 47 * 60_000).toISOString(), user: { id: u.id, name: u.fullName }, patient: { id: p.id, name: `${p.firstName} ${p.lastName}` }, action, detail: null };
    });
  }
  return logDb;
}
const SEED_MSG: [MessageTemplate['event'], MessageTemplate['channel'], string, string][] = [
  ['RANDEVU_ONAY', 'SMS', 'Randevu onayı (SMS)', 'Sayın {hasta}, {tarih} {saat} tarihli randevunuz oluşturulmuştur. {klinik}'],
  ['RANDEVU_HATIRLATMA', 'SMS', 'Randevu hatırlatma (SMS)', 'Sayın {hasta}, {tarih} {saat} randevunuzu hatırlatırız. Onaylamak ya da ertelemek için: {link} {klinik}'],
  ['RANDEVU_HATIRLATMA', 'WHATSAPP', 'Randevu hatırlatma (WhatsApp)', 'Merhaba {hasta}, {tarih} {saat} randevunuzu hatırlatırız. Onaylamak ya da ertelemek için bağlantıya dokunun: {link} {klinik}'],
  ['RANDEVU_DEGISIKLIK', 'SMS', 'Randevu değişikliği (SMS)', RESCHEDULE_TEMPLATE],
  ['TEDAVI_SONRASI', 'WHATSAPP', 'Tedavi sonrası bilgilendirme', 'Geçmiş olsun {hasta}. İşlem sonrası bilgilendirme notunuzu ekte gönderiyoruz; sorunuz olursa bize yazabilirsiniz. {klinik}'],
  ['KONTROL_HATIRLATMA', 'SMS', 'Kontrol zamanı', 'Sayın {hasta}, 6 aylık diş kontrolünüzün zamanı geldi. Randevu için bizi arayabilirsiniz. {klinik}'],
  ['YARIM_TEDAVI', 'SMS', 'Yarım kalan tedavi', 'Sayın {hasta}, tedavinizin devam eden aşamaları için sizi bekliyoruz. Uygun gününüzü bildirmek için bizi arayabilirsiniz. {klinik}'],
  ['UZUN_SURE', 'SMS', 'Uzun süredir gelmeyen', 'Sayın {hasta}, uzun zamandır görüşemedik. Diş sağlığınız için kontrole bekleriz; randevu için bizi arayabilirsiniz. {klinik}'],
  ['DOGUM_GUNU', 'SMS', 'Doğum günü', 'Doğum gününüzü kutlarız {hasta}. Size özel küçük bir hediyemiz var; uygun olduğunuzda kliniğimize bekleriz. {klinik}'],
];
const msgDb: MessageTemplate[] = SEED_MSG.map(([event, channel, title, body], i) => ({ id: `m${i}`, event, channel, title, body, active: true, updatedAt: daysAgo(20) }));
let channelDb: ChannelSettings = { ...DEFAULT_CHANNELS, sms: { enabled: true, sender: 'DENTCLUB' } };
const lowerTr = (v: string) => v.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
const docName = (v: string) => lowerTr(v.replace(/^dt\.?\s*/i, ''));

export const demoSettingsApi: Pick<Api, 'accessLogs' | 'messageTemplates' | 'saveMessageTemplate' | 'channels' | 'saveChannels' | 'importRows' | 'backupStatus' | 'backupNow'> = {
  async accessLogs(q) {
    await sleep(80);
    needPerm('log:oku');
    const t = q.q ? lowerTr(q.q) : '';
    const all = demoLogs().filter((l) =>
      (!q.userId || l.user?.id === q.userId) && (!q.patientId || l.patient?.id === q.patientId) && (!q.action || l.action.startsWith(`${q.action}:`)) &&
      (!t || lowerTr(l.patient?.name ?? '').includes(t)) && (!q.from || l.at.slice(0, 10) >= q.from) && (!q.to || l.at.slice(0, 10) <= q.to));
    const page = q.page ?? 1;
    return { items: all.slice((page - 1) * 50, page * 50), total: all.length, page, pageSize: 50 };
  },
  async messageTemplates() {
    await sleep(60);
    needPerm('ayar:yonet');
    return msgDb.map((m) => ({ ...m }));
  },
  async saveMessageTemplate(input, id) {
    await sleep();
    needPerm('ayar:yonet');
    const f: { field: string; message: string }[] = [];
    const title = input.title.trim();
    const body = input.body.trim();
    if (title.length < 3) f.push({ field: 'title', message: 'Başlık gerekli' });
    if (body.length < 10) f.push({ field: 'body', message: 'Mesaj metni gerekli' });
    const bad = unknownMessageVars(body);
    if (bad.includes('hekim') || namesDoctor(body, doctors.map((d) => d.name))) f.push({ field: 'body', message: NO_DOCTOR_IN_MESSAGE });
    else if (bad.length) f.push({ field: 'body', message: `Tanımsız değişken: ${bad.map((k) => `{${k}}`).join(', ')}` });
    for (const m of adIssues(body)) f.push({ field: 'body', message: `Reklam yasağı: ${m}` });
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    if (msgDb.some((m) => m.id !== id && m.title === title)) throw new ApiError(409, 'Bu başlıkla bir şablon zaten var.');
    const v = { ...input, title, body, updatedAt: new Date().toISOString() };
    if (id) {
      const m = msgDb.find((x) => x.id === id);
      if (!m) throw new ApiError(404, 'Şablon bulunamadı.');
      return { ...Object.assign(m, v) };
    }
    const m = { id: uid(), ...v };
    msgDb.push(m);
    return { ...m };
  },
  async channels() {
    await sleep(60);
    needPerm('ayar:yonet');
    return structuredClone(channelDb);
  },
  async saveChannels(input) {
    await sleep();
    needPerm('ayar:yonet');
    const f: { field: string; message: string }[] = [];
    if (input.clinicName.trim().length < 2) f.push({ field: 'clinicName', message: 'Klinik adı gerekli' });
    if (input.sms.enabled && input.sms.sender.trim().length < 3) f.push({ field: 'sms.sender', message: 'SMS başlığı gerekli' });
    if (input.sms.sender.length > 11) f.push({ field: 'sms.sender', message: 'SMS başlığı en fazla 11 karakter' });
    if (input.whatsapp.enabled && input.whatsapp.number.replace(/\D/g, '').length < 10) f.push({ field: 'whatsapp.number', message: 'WhatsApp numarası gerekli' });
    if (input.eposta.enabled && !/^\S+@\S+\.\S+$/.test(input.eposta.from)) f.push({ field: 'eposta.from', message: 'Gönderen e-posta geçersiz' });
    if (!(input.reminderHours >= 1 && input.reminderHours <= 72)) f.push({ field: 'reminderHours', message: '1–72 saat olmalı' });
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    channelDb = structuredClone({ ...input, whatsapp: { ...input.whatsapp, number: input.whatsapp.number.replace(/\D/g, '') } });
    return structuredClone(channelDb);
  },
  /** Önizlemede satırlar API kurallarıyla kontrol edilir ve sayılır; kayıt yazılmaz. */
  async importRows(kind, rows, dryRun) {
    await sleep(300);
    needPerm('ayar:yonet');
    const errors: { row: number; message: string }[] = [];
    const conflicts: { row: number; message: string }[] = [];
    const taken: { row: number; doctor: string; from: number; to: number }[] = [];
    let created = 0;
    let skipped = 0;
    const req = IMPORT_FIELDS[kind].filter((x) => x.required);
    const doctor = (v: string) => staff.filter((u) => isDoctorRole(u.role) && (u.email === lowerTr(v) || docName(u.fullName) === docName(v) || docName(u.fullName).split(' ').includes(docName(v)))).length === 1;
    const patient = (v: Record<string, string>) => {
      if (v.tc) return patients.some((p) => p.nationalId === v.tc) || `TC ${v.tc} ile hasta bulunamadı`;
      const ph = (v.telefon ?? '').replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '');
      return !ph ? 'Hasta için TC ya da telefon gerekli' : patients.some((p) => p.phone === ph) || `${ph} telefonlu hasta bulunamadı`;
    };
    for (const { row, values } of rows) {
      const v = { ...values };
      if (kind === 'HASTA' && !v.ad && v.adSoyad) { const parts = v.adSoyad.trim().split(/\s+/); v.soyad = parts.length > 1 ? parts.pop()! : ''; v.ad = parts.join(' '); }
      const miss = req.filter((x) => !v[x.key]?.trim());
      let e: string | null = miss.length ? `Eksik: ${miss.map((x) => x.label).join(', ')}` : null;
      if (!e && kind === 'HASTA') {
        const ph = v.telefon.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '');
        if (ph.length !== 10) e = 'Telefon 10 haneli olmalı';
        else if (v.tc && !isValidTc(v.tc)) e = 'TC kimlik no geçersiz';
        else if (v.dogumTarihi && !parseTrDate(v.dogumTarihi)) e = 'Doğum tarihi okunamadı (GG.AA.YYYY)';
        else if ((v.tc && patients.some((p) => p.nationalId === v.tc)) || patients.some((p) => p.phone === ph && lowerTr(`${p.firstName} ${p.lastName}`) === lowerTr(`${v.ad} ${v.soyad}`))) { skipped++; continue; }
      } else if (!e) {
        const p = patient(v);
        if (p !== true) e = p;
        else if ((kind === 'RANDEVU' || kind === 'PLAN') && !doctor(v.hekim)) e = `Hekim bulunamadı: ${v.hekim}`;
        else if (kind === 'RANDEVU' && (!parseTrDate(v.tarih) || !parseTime(v.saat))) e = 'Tarih/saat okunamadı (GG.AA.YYYY, SS:DD)';
        else if ((kind === 'PLAN' || kind === 'BAKIYE') && parseTlToKurus(v.tutar) === null) e = 'Tutar okunamadı';
        else if (kind === 'PLAN' && v.dis && !isValidTooth(Number(v.dis))) e = `Diş no geçersiz: ${v.dis}`;
        else if (kind === 'BAKIYE' && parseTlToKurus(v.tutar) === 0) { skipped++; continue; }
      }
      if (e) errors.push({ row, message: e });
      else created++;
      if (!e && kind === 'RANDEVU') {
        const date = parseTrDate(v.tarih)!;
        const time = parseTime(v.saat)!;
        const from = Date.parse(at(date, time));
        const slot = { row, doctor: docName(v.hekim), from, to: from + Number(v.sure || 30) * 60_000 };
        ensureDay(date);
        const others = [
          ...taken.filter((t) => t.doctor === slot.doctor && t.from < slot.to && t.to > slot.from).map((t) => `dosyadaki satır ${t.row}`),
          ...rows_().filter((r) => docName(doctors.find((d) => d.id === r.doctorId)!.name) === slot.doctor && !INACTIVE_STATUSES.includes(r.status) && Date.parse(r.startsAt) < slot.to && Date.parse(r.endsAt) > slot.from).map((r) => { const p = findPatient(r.patientId); return `kayıtlı randevu (${p.firstName} ${p.lastName})`; }),
        ];
        if (others.length) conflicts.push({ row, message: `${v.hekim}, ${v.tarih} ${time}: ${others.join(', ')} ile çakışıyor` });
        taken.push(slot);
      }
    }
    return { kind, dryRun, total: rows.length, created, skipped, errors, conflicts };
  },
  async backupStatus() {
    await sleep(60);
    needPerm('ayar:yonet');
    const last = new Date(`${clinicDate()}T03:00:00+03:00`);
    return { enabled: true, dir: 'C:\\DentclubYedek', hour: 3, keep: 14, running: false, last: { at: last.toISOString(), file: `dentclub-${clinicDate().replace(/-/g, '')}-0300.dump`, sizeBytes: 18_400_000 }, lastError: null, nextAt: new Date(last.getTime() + 86400_000).toISOString() };
  },
  async backupNow() {
    await sleep(900);
    needPerm('ayar:yonet');
    const s = await demoSettingsApi.backupStatus();
    const now = new Date();
    return { ...s, last: { at: now.toISOString(), file: `dentclub-${clinicDate().replace(/-/g, '')}-${now.toTimeString().slice(0, 5).replace(':', '')}.dump`, sizeBytes: 18_420_000 } };
  },
};

// ── Laboratuvar (DENT-15): API kurallarının aynası ─────────────────────
const labDb: LabView[] = [
  { id: 'l0', name: 'Örnek Dental Lab', phone: '2120000001', contact: 'Teknisyen A', note: null, active: true },
  { id: 'l1', name: 'Örnek Zirkonyum Lab', phone: '2120000002', contact: 'Teknisyen B', note: 'Zirkonyum ve e.max', active: true },
  { id: 'l2', name: 'Örnek Protez Lab', phone: '2120000003', contact: 'Teknisyen C', note: 'Hareketli protez', active: true },
];
type DemoLabOrder = Omit<LabOrderView, 'fitting' | 'lateDays' | 'patient' | 'doctor' | 'lab'> & { patientId: string; doctorId: string; labId: string };
const labOrderDb: DemoLabOrder[] = [];
const dayOf = (n: number) => clinicDayIso(new Date(Date.now() + n * 86400_000));
function clinicDayIso(d: Date) {
  return new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}
function labView(o: DemoLabOrder): LabOrderView {
  const p = findPatient(o.patientId);
  const closed = o.status === 'TAKILDI' || o.status === 'IPTAL';
  const { patientId: _p, doctorId: _d, labId: _l, ...rest } = o;
  return {
    ...rest, events: [...o.events],
    patient: { id: p.id, name: `${p.firstName} ${p.lastName}` },
    doctor: { id: o.doctorId, name: staff.find((u) => u.id === o.doctorId)?.fullName ?? '' },
    lab: { id: o.labId, name: labDb.find((l) => l.id === o.labId)?.name ?? '' },
    fitting: closed ? null : labFittingWindow(o.dueDate), lateDays: labLateDays(o, dayOf(0)),
  };
}
function findLabOrder(id: string) {
  const o = labOrderDb.find((x) => x.id === id);
  if (!o) throw new ApiError(404, 'İş emri bulunamadı.');
  return o;
}
const activeLab = (id: string) => {
  if (!labDb.some((l) => l.id === id && l.active)) throw new ApiError(400, 'Laboratuvar geçerli değil.');
};
const isDoc = () => !!session && isDoctorRole(session.role);

export const demoLabApi: Pick<Api, 'labs' | 'saveLab' | 'labOrders' | 'labOrder' | 'labAlerts' | 'createLabOrder' | 'updateLabOrder' | 'setLabStatus'> = {
  async labs(all) {
    await sleep(60);
    needPerm('lab:yaz');
    return labDb.filter((l) => all || l.active).map((l) => ({ ...l })).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  },
  async saveLab(input, id) {
    await sleep();
    needPerm('ayar:yonet');
    const name = input.name.trim();
    if (name.length < 2) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'name', message: 'Laboratuvar adı gerekli' }]);
    if (labDb.some((l) => l.name === name && l.id !== id)) throw new ApiError(409, 'Bu adla bir laboratuvar var.');
    const v: LabView = { id: id ?? uid(), name, phone: input.phone?.trim() || null, contact: input.contact?.trim() || null, note: input.note?.trim() || null, active: input.active ?? true };
    const i = labDb.findIndex((l) => l.id === id);
    if (id && i < 0) throw new ApiError(404, 'Laboratuvar bulunamadı.');
    if (i >= 0) labDb[i] = v;
    else labDb.push(v);
    return { ...v };
  },
  async labOrders(q) {
    await sleep(80);
    needPerm('lab:yaz');
    const today = dayOf(0);
    return labOrderDb
      .filter((o) => (!q.labId || o.labId === q.labId) && (!q.patientId || o.patientId === q.patientId))
      .filter((o) => (q.view === 'hepsi' ? true : q.view === 'geciken' ? labLateDays(o, today) > 0 : o.status !== 'TAKILDI' && o.status !== 'IPTAL'))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.no - a.no)
      .map(labView);
  },
  async labOrder(id) {
    await sleep(40);
    needPerm('lab:yaz');
    return labView(findLabOrder(id));
  },
  async labAlerts() {
    await sleep(60);
    needPerm('lab:yaz');
    const own = session!.role === 'HEKIM' || session!.role === 'GECE_HEKIMI';
    return labOrderDb.filter((o) => labLateDays(o, dayOf(0)) > 0 && (!own || o.doctorId === session!.id)).map(labView);
  },
  async createLabOrder(input) {
    await sleep();
    needPerm('lab:yaz');
    findPatient(input.patientId);
    if (!staff.some((u) => u.id === input.doctorId && u.role !== 'ASISTAN')) throw new ApiError(400, 'İşin hekimi geçerli değil.');
    activeLab(input.labId);
    if (!input.workType.trim()) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'workType', message: 'İşin türü gerekli' }]);
    if (input.dueDate < dayOf(0)) throw new ApiError(400, 'Teslim tarihi geçmişte olamaz.');
    const status: LabStatus = input.sendNow ? 'LABDA' : 'HAZIRLANIYOR';
    const now = new Date().toISOString();
    const o: DemoLabOrder = {
      id: uid(), no: labOrderDb.reduce((m, x) => Math.max(m, x.no), 1000) + 1, patientId: input.patientId, doctorId: input.doctorId, labId: input.labId,
      planItemId: input.planItemId ?? null, workType: input.workType.trim(), teeth: input.teeth?.trim() || null, shade: input.shade?.trim() || null, note: input.note?.trim() || null,
      status, sentAt: input.sendNow ? dayOf(0) : null, dueDate: input.dueDate, deliveredAt: null, costKurus: input.costKurus ?? null,
      createdBy: session!.fullName, createdAt: now, events: [{ at: now, status, note: null, by: session!.fullName }],
    };
    labOrderDb.push(o);
    return labView(o);
  },
  async updateLabOrder(id, input) {
    await sleep();
    needPerm('lab:yaz');
    const o = findLabOrder(id);
    if (o.status === 'TAKILDI' || o.status === 'IPTAL') throw new ApiError(409, 'Biten ya da iptal edilen iş değiştirilemez.');
    if (input.labId && input.labId !== o.labId) {
      if (!isDoc()) throw new ApiError(403, 'Laboratuvarı hekim seçer.');
      if (o.status !== 'HAZIRLANIYOR') throw new ApiError(409, 'Laba gönderilmiş işin laboratuvarı değiştirilemez.');
      activeLab(input.labId);
      o.labId = input.labId;
    }
    if (input.dueDate) o.dueDate = input.dueDate;
    if (input.costKurus !== undefined) o.costKurus = input.costKurus;
    if (input.shade !== undefined) o.shade = input.shade?.trim() || null;
    if (input.note !== undefined) o.note = input.note?.trim() || null;
    return labView(o);
  },
  async setLabStatus(id, input) {
    await sleep();
    needPerm('lab:yaz');
    const o = findLabOrder(id);
    const from = o.status;
    if (!LAB_TRANSITIONS[from].includes(input.status)) throw new ApiError(409, `"${LAB_STATUS_LABELS[from]}" durumundaki iş "${LAB_STATUS_LABELS[input.status]}" yapılamaz.`);
    const today = dayOf(0);
    if (input.status === 'LABDA') {
      if (input.dueDate) {
        if (input.dueDate < today) throw new ApiError(400, 'Teslim tarihi geçmişte olamaz.');
        o.dueDate = input.dueDate;
      } else if (from !== 'HAZIRLANIYOR') throw new ApiError(400, 'Laba geri gönderirken yeni teslim tarihi girilmeli.');
      o.sentAt = today;
      o.deliveredAt = null;
    }
    if (input.status === 'GELDI') o.deliveredAt = today;
    o.status = input.status;
    o.events.push({ at: new Date().toISOString(), status: input.status, note: input.note?.trim() || null, by: session!.fullName });
    return labView(o);
  },
};
{
  const ev = (n: number, status: LabStatus, by: string, note: string | null = null) => ({ at: daysAgo(n), status, note, by });
  labOrderDb.push(
    { id: uid(), no: 1001, patientId: 'h0', doctorId: 'd2', labId: 'l1', planItemId: null, workType: 'İmplant üstü zirkonyum kron', teeth: '47', shade: 'A2', note: 'Vidalı, açı düzeltmeli abutment', status: 'LABDA', sentAt: dayOf(-9), dueDate: dayOf(-2), deliveredAt: null, costKurus: 250000, createdBy: 'Dt. Nazlı Alpdoğan', createdAt: daysAgo(9), events: [ev(9, 'HAZIRLANIYOR', 'Dt. Nazlı Alpdoğan'), ev(9, 'LABDA', 'Selin Koç', 'Kuryeyle gitti')] },
    { id: uid(), no: 1002, patientId: 'h3', doctorId: 'd1', labId: 'l0', planItemId: null, workType: 'Metal destekli porselen köprü', teeth: '14-16', shade: 'A3', note: null, status: 'GELDI', sentAt: dayOf(-8), dueDate: dayOf(-1), deliveredAt: dayOf(-1), costKurus: 360000, createdBy: 'Selin Koç', createdAt: daysAgo(8), events: [ev(8, 'HAZIRLANIYOR', 'Selin Koç'), ev(8, 'LABDA', 'Selin Koç'), ev(1, 'GELDI', 'Selin Koç')] },
    { id: uid(), no: 1003, patientId: 'h1', doctorId: 'd1', labId: 'l2', planItemId: null, workType: 'Alt tam protez', teeth: null, shade: null, note: 'Ölçü kaşığı bireysel', status: 'HAZIRLANIYOR', sentAt: null, dueDate: dayOf(6), deliveredAt: null, costKurus: 420000, createdBy: 'Selin Koç', createdAt: daysAgo(0), events: [ev(0, 'HAZIRLANIYOR', 'Selin Koç')] },
  );
}

// ── Reçete (DENT-14): API kurallarının aynası ──────────────────────────
const rxTplDb: RxTemplate[] = [
  { id: 'rt0', name: 'Çekim sonrası', diagnosis: 'Post op med', active: true, items: [
    { name: 'Amoklavin 1 gr tb.', boxes: 1, usage: '2x1', note: null },
    { name: 'Apranax Forte 550 mg tb.', boxes: 1, usage: '2x1', note: 'Tok karnına' },
    { name: 'Klorhex gargara', boxes: 1, usage: '3x1', note: null },
  ] },
  { id: 'rt1', name: 'Çekim sonrası (penisilin alerjisi)', diagnosis: 'Post op med', active: true, items: [
    { name: 'Cleocin 300 mg kaps.', boxes: 1, usage: '3x1', note: null },
    { name: 'Parol 500 mg tb.', boxes: 1, usage: '3x1', note: null },
    { name: 'Klorhex gargara', boxes: 1, usage: '3x1', note: null },
  ] },
  { id: 'rt2', name: 'Ağrı kesici', diagnosis: 'Pulpitis', active: true, items: [{ name: 'Arveles 25 mg tb.', boxes: 1, usage: '2x1', note: 'Tok karnına' }] },
];
const rxDb: PrescriptionView[] = [];
function rxCheck(diagnosis: string, items: RxItem[]) {
  const f: { field: string; message: string }[] = [];
  if (diagnosis.trim().length < 2) f.push({ field: 'diagnosis', message: 'Tanı gerekli' });
  if (!items.length) f.push({ field: 'items', message: 'En az bir ilaç yazılmalı' });
  items.forEach((it, i) => {
    if (it.name.trim().length < 2) f.push({ field: `items.${i}.name`, message: 'İlaç adı gerekli' });
    if (!(it.boxes >= 1 && it.boxes <= 10)) f.push({ field: `items.${i}.boxes`, message: '1–10 kutu' });
    if (!it.usage.trim()) f.push({ field: `items.${i}.usage`, message: 'Kullanım gerekli' });
  });
  if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
  return items.map((it) => ({ name: it.name.trim(), boxes: it.boxes, usage: it.usage.trim(), note: it.note?.trim() || null }));
}
export const demoRxApi: Pick<Api, 'rxTemplates' | 'saveRxTemplate' | 'prescriptions' | 'createPrescription' | 'sendPrescriptionSms'> = {
  async rxTemplates(all) {
    await sleep(60);
    needPerm('recete:yaz');
    return structuredClone(rxTplDb.filter((t) => all || t.active)).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  },
  async saveRxTemplate(input, id) {
    await sleep();
    needPerm('recete:yaz');
    const name = input.name.trim();
    if (name.length < 2) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'name', message: 'Şablon adı gerekli' }]);
    const items = rxCheck(input.diagnosis, input.items);
    if (rxTplDb.some((t) => t.name === name && t.id !== id)) throw new ApiError(409, 'Bu adla bir şablon var.');
    const v: RxTemplate = { id: id ?? uid(), name, diagnosis: input.diagnosis.trim(), items, active: input.active };
    const i = rxTplDb.findIndex((t) => t.id === id);
    if (id && i < 0) throw new ApiError(404, 'Şablon bulunamadı.');
    if (i >= 0) rxTplDb[i] = v;
    else rxTplDb.push(v);
    return structuredClone(v);
  },
  async prescriptions(pid) {
    await sleep(60);
    needPerm('recete:yaz');
    return structuredClone(rxDb.filter((r) => r.patient.id === pid)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async createPrescription(pid, input) {
    await sleep();
    needPerm('recete:yaz');
    if (!isDoctorRole(session!.role)) throw new ApiError(403, 'Reçeteyi hekim yazar.');
    const p = findPatient(pid);
    const items = rxCheck(input.diagnosis, input.items);
    const conflicts = rxConflicts(items, anamnesisDb.get(pid)?.at(-1)?.data ?? null);
    const reason = input.overrideReason?.trim() || null;
    if (conflicts.length && (reason?.length ?? 0) < 5) throw new ApiError(400, 'Alerji / ilaç uyarısı var; devam etmek için gerekçe yazın.', [{ field: 'overrideReason', message: 'Gerekçe gerekli (en az 5 karakter)' }]);
    const v: PrescriptionView = {
      id: uid(), no: rxDb.reduce((m, x) => Math.max(m, x.no), 70423) + 1,
      patient: { id: p.id, name: `${p.firstName} ${p.lastName}`, nationalId: p.nationalId, phone: p.phone },
      doctor: { id: session!.id, name: session!.fullName }, diagnosis: input.diagnosis.trim(), items, conflicts,
      overrideReason: conflicts.length ? reason : null, smsAt: null, smsText: null, createdAt: new Date().toISOString(),
    };
    rxDb.push(v);
    return structuredClone(v);
  },
  async sendPrescriptionSms(id) {
    await sleep();
    needPerm('recete:yaz');
    const v = rxDb.find((r) => r.id === id);
    if (!v) throw new ApiError(404, 'Reçete bulunamadı.');
    // Önizleme test modudur: gerçek SMS gitmez
    return { ...structuredClone(v), smsText: rxSmsText(v, channelDb.clinicName), smsTest: true };
  },
};

// ── Ödeme ve taksit (DENT-16) — API kurallarının aynası ─────────────────────
type DemoPayment = PaymentView & { createdByRole: string };
const payDb: DemoPayment[] = [];
const ppDb = new Map<string, { id: string; type: PaymentPlanType; downKurus: number; note: string | null; createdAt: string; items: { id: string; no: number; dueDate: string; amountKurus: number; note: string | null; remindedAt: string | null }[] }>();
const approvedPlans = (pid?: string) => planDb.filter((p) => p.status === 'ONAYLANDI' && (!pid || p.patientId === pid)).map(planSummary);
// DENT-64/65 (API aynası): plan muayeneye bağlı; ödeme tedavilere dağıtılır, dağıtılmayan kısım avanstır.
const rootOf = (planId: string) => planDb.find((p) => p.id === planId)?.rootId ?? planId;
/** Kök sürüm: muayenesi yoksa açıldığı andaki son muayene, o da yoksa ilk muayene (migration kuralı). */
function planExam(planId: string): string | null {
  const r = planDb.find((p) => p.id === rootOf(planId));
  if (!r) return null;
  if (r.examinationId !== undefined) return r.examinationId;
  const ex = examDb.filter((e) => e.patientId === r.patientId).sort((a, b) => a.at.localeCompare(b.at));
  return ([...ex].reverse().find((e) => e.at <= r.createdAt) ?? ex[0])?.id ?? null;
}
const lastExam = (pid: string) => examDb.filter((e) => e.patientId === pid).sort((a, b) => b.at.localeCompare(a.at))[0]?.id ?? null;
const ownerPlan = (planId: string) => { const r = rootOf(planId); return approvedPlans().find((p) => rootOf(p.id) === r)?.id ?? null; };
const sign = (x: { refund: boolean }) => (x.refund ? -1 : 1);
function planPaid(planId: string) {
  let n = 0;
  for (const x of payDb) if (!x.cancelledAt) for (const a of x.allocations) if (ownerPlan(a.planId) === planId) n += sign(x) * a.amountKurus;
  return n;
}
function ppView(planId: string): PaymentPlanView | null {
  const pp = ppDb.get(planId);
  if (!pp) return null;
  return { id: pp.id, type: pp.type, downKurus: pp.downKurus, note: pp.note, createdAt: pp.createdAt, installments: allocateInstallments(pp.downKurus, pp.items, planPaid(planId), clinicDate()) };
}
function dueList(until: string): DueInstallment[] {
  const mineOnly = session && (session.role === 'HEKIM' || session.role === 'GECE_HEKIMI');
  return approvedPlans().filter((p) => !mineOnly || p.doctor.id === session!.id).flatMap((p) => {
    const v = ppView(p.id);
    const pt = findPatient(p.patient.id);
    return (v?.installments ?? []).filter((i) => i.status !== 'ODENDI' && i.dueDate <= until).map((i) => ({
      id: i.id, patient: { id: pt.id, name: `${pt.firstName} ${pt.lastName}`, phone: pt.phone }, doctor: p.doctor, planId: p.id, planTitle: p.title, type: v!.type,
      no: i.no, count: v!.installments.length, dueDate: i.dueDate, amountKurus: i.amountKurus, paidKurus: i.paidKurus, lateDays: i.lateDays, remindedAt: i.remindedAt,
    }));
  }).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
let paySeeded = false;
function seedPayments() {
  if (paySeeded) return;
  paySeeded = true;
  const p = approvedPlans()[0];
  if (!p) return;
  const t = clinicDate();
  const rest = p.totalKurus - Math.round(p.totalKurus * 0.3);
  ppDb.set(p.id, { id: uid(), type: 'TAKSIT', downKurus: p.totalKurus - rest, note: 'Mail order, 4 taksit', createdAt: daysAgo(16),
    items: splitInstallments(rest, 4, addDays(t, -40)).map((x, i) => ({ ...x, id: uid(), no: i + 1, note: null, remindedAt: null })) });
  payDb.push({ id: uid(), patientId: p.patient.id, planId: p.id, planTitle: p.title, examinationId: planExam(p.id), unallocatedKurus: 0,
    allocations: [{ id: uid(), planId: p.id, planTitle: p.title, amountKurus: p.totalKurus - rest, createdAt: daysAgo(16) }], amountKurus: p.totalKurus - rest, method: 'NAKIT', cardInstallments: null, refund: false, paidAt: addDays(t, -16), note: 'Peşinat', by: 'Selin Koç', createdAt: daysAgo(16), cancelledAt: null, cancelReason: null, createdByRole: 'ASISTAN' });
}
const payView = ({ createdByRole: _r, ...x }: DemoPayment): PaymentView => ({
  ...x, unallocatedKurus: x.cancelledAt ? 0 : x.amountKurus - x.allocations.filter((a) => ownerPlan(a.planId)).reduce((n, a) => n + a.amountKurus, 0),
});
function demoLedger(pid: string): PatientAccount {
  const plans: PlanAccount[] = approvedPlans(pid).map((p) => {
    const paid = planPaid(p.id);
    return { planId: p.id, examinationId: planExam(p.id), title: p.title, doctor: p.doctor, approvedAt: null, totalKurus: p.totalKurus, paidKurus: paid, remainingKurus: p.totalKurus - paid, paymentPlan: ppView(p.id) };
  });
  const payments = payDb.filter((x) => x.patientId === pid).map(payView).sort((a, b) => b.paidAt.localeCompare(a.paidAt) || b.createdAt.localeCompare(a.createdAt));
  const late = (a: PlanAccount) => a.paymentPlan?.installments.filter((i) => i.status === 'GECIKTI').reduce((n, i) => n + i.amountKurus - i.paidKurus, 0) ?? 0;
  const ex = buildExamAccounts({
    exams: examDb.filter((e) => e.patientId === pid),
    plans: plans.map((a) => ({ id: a.planId, examinationId: a.examinationId, totalKurus: a.totalKurus, paidKurus: a.paidKurus, lateKurus: late(a) })),
    payments: payments.map((x) => ({ examinationId: x.examinationId, unallocatedKurus: sign(x) * x.unallocatedKurus })),
    openingKurus: 0,
  });
  const total = plans.reduce((n, a) => n + a.totalKurus, 0);
  const paid = payments.filter((x) => !x.cancelledAt).reduce((n, x) => n + sign(x) * x.amountKurus, 0);
  return {
    patientId: pid, openingKurus: 0, generalPaidKurus: ex.advanceKurus, plans, totalKurus: total, paidKurus: paid, remainingKurus: total - paid,
    lateKurus: plans.reduce((n, a) => n + late(a), 0), payments, exams: ex.exams, currentExamId: ex.currentExamId, previousDebtKurus: ex.previousDebtKurus, advanceKurus: ex.advanceKurus,
  };
}
function checkAlloc(acc: PatientAccount, refund: boolean, available: number, rows: AllocationInput[]) {
  const err = allocationError(available, 0, rows);
  if (err) throw new ApiError(400, err);
  for (const r of rows) {
    const pl = acc.plans.find((x) => x.planId === r.planId);
    if (!pl) throw new ApiError(409, 'Ödeme yalnız bu hastanın onaylı tedavi planına dağıtılır.');
    const cap = refund ? pl.paidKurus : pl.remainingKurus;
    if (r.amountKurus > cap) throw new ApiError(400, `${pl.title}: en fazla ${formatKurus(Math.max(0, cap))} ${refund ? 'iade edilebilir' : 'dağıtılabilir'}.`);
  }
}

// ── DENT-22 kasa kapanışı ve hakediş (API kurallarının aynası) ──
const closeDb = new Map<string, CashClosing>();
const lockDb = new Map<string, { at: string; by: string; rows: EarningRow[]; unassignedKurus: number }>();
function assertOpen(day: string) {
  if (closeDb.has(day)) throw new ApiError(409, 'Bu günün kasası kapatıldı; ödeme girilemez ya da iptal edilemez.');
  if (lockDb.has(day.slice(0, 7))) throw new ApiError(409, 'Bu ayın hakedişi kilitlendi; ödeme girilemez ya da iptal edilemez.');
}
function computeEarnings(month: string) {
  const { from, to } = monthRange(month);
  const plans = new Map(approvedPlans().map((p) => [p.id, p.doctor.id]));
  const v = new Map<string, { c: number; r: number; l: number }>();
  const get = (id: string) => v.get(id) ?? v.set(id, { c: 0, r: 0, l: 0 }).get(id)!;
  let unassignedKurus = 0;
  for (const x of payDb) {
    if (x.cancelledAt || x.paidAt < from || x.paidAt > to) continue;
    const d = x.planId ? plans.get(x.planId) : undefined;
    if (!d) unassignedKurus += x.refund ? -x.amountKurus : x.amountKurus;
    else if (x.refund) get(d).r += x.amountKurus;
    else get(d).c += x.amountKurus;
  }
  for (const o of labOrderDb) {
    const day = o.deliveredAt ?? o.sentAt;
    if (o.costKurus && day && day >= from && day <= to) get(o.doctorId).l += o.costKurus;
  }
  const rows: EarningRow[] = doctors.map((d) => {
    const x = v.get(d.id) ?? { c: 0, r: 0, l: 0 };
    const role = d.role as EarningRole;
    return { doctor: { id: d.id, name: d.name, role }, collectedKurus: x.c, refundKurus: x.r, labKurus: x.l, ...computeEarning(x.c, x.r, x.l, role) };
  });
  return { rows, unassignedKurus };
}

export const demoPaymentApi: Pick<Api, 'account' | 'addPayment' | 'allocatePayment' | 'cancelPayment' | 'savePaymentPlan' | 'paymentOverview' | 'remindInstallment' | 'closeCashDay' | 'earnings' | 'lockEarnings'> = {
  async closeCashDay(input) {
    await sleep();
    needPerm('odeme:yaz');
    if (input.day > clinicDate()) throw new ApiError(400, 'İleri tarihli gün kapatılamaz.');
    if (closeDb.has(input.day)) throw new ApiError(409, 'Bu günün kasası zaten kapatıldı.');
    const totals: CashClosing['totals'] = {};
    for (const x of payDb) if (x.paidAt === input.day && !x.cancelledAt) totals[x.method] = (totals[x.method] ?? 0) + (x.refund ? -x.amountKurus : x.amountKurus);
    const exp = totals.NAKIT ?? 0;
    const c: CashClosing = { day: input.day, totals, expectedCashKurus: exp, countedKurus: input.countedKurus, diffKurus: input.countedKurus - exp, note: input.note || null, by: session!.fullName, at: new Date().toISOString() };
    closeDb.set(input.day, c);
    return c;
  },
  async earnings(month) {
    await sleep(60);
    needPerm('hakedis:oku');
    seedPayments();
    const l = lockDb.get(month);
    const { rows, unassignedKurus } = l ?? computeEarnings(month);
    const admin = session!.role === 'YONETICI';
    return { month, locked: l ? { at: l.at, by: l.by } : null, rows: admin ? rows : rows.filter((r) => r.doctor.id === session!.id), unassignedKurus: admin ? unassignedKurus : null };
  },
  async lockEarnings(month) {
    await sleep();
    if (session?.role !== 'YONETICI') throw new ApiError(403, 'Hakedişi yalnız yönetici kilitler.');
    if (month >= clinicDate().slice(0, 7)) throw new ApiError(400, 'Yalnız biten ay kilitlenir.');
    if (lockDb.has(month)) throw new ApiError(409, 'Bu ay zaten kilitli.');
    lockDb.set(month, { at: new Date().toISOString(), by: session.fullName, ...computeEarnings(month) });
    return this.earnings(month);
  },
  async account(pid) {
    await sleep(60);
    needPerm('odeme:oku');
    seedPayments();
    findPatient(pid);
    return demoLedger(pid);
  },
  async addPayment(pid, input) {
    await sleep();
    needPerm('odeme:yaz');
    if (!input.amountKurus || input.amountKurus <= 0) throw new ApiError(400, 'Tutar sıfırdan büyük olmalı', [{ field: 'amountKurus', message: 'Tutar sıfırdan büyük olmalı' }]);
    if (input.paidAt > clinicDate()) throw new ApiError(400, 'İleri tarihli ödeme girilemez.');
    assertOpen(input.paidAt);
    seedPayments();
    const acc = demoLedger(pid);
    if (input.planId && !acc.plans.some((p) => p.planId === input.planId)) throw new ApiError(409, 'Ödeme yalnız onaylı plana bağlanır.');
    let rows = input.allocations;
    if (!rows) {
      const pa = input.planId ? acc.plans.find((x) => x.planId === input.planId) : null;
      const cap = pa ? Math.max(0, input.refund ? pa.paidKurus : pa.remainingKurus) : 0;
      rows = pa && cap > 0 ? [{ planId: pa.planId, amountKurus: Math.min(cap, input.amountKurus) }] : [];
    }
    checkAlloc(acc, !!input.refund, input.amountKurus, rows);
    const first = rows[0]?.planId ?? null;
    const examinationId = input.examinationId !== undefined ? input.examinationId : first ? planExam(first) : lastExam(pid);
    const card = input.method === 'KART' || input.method === 'MAIL_ORDER';
    const now = new Date().toISOString();
    const title = (id: string) => acc.plans.find((p) => p.planId === id)!.title;
    const x: DemoPayment = { id: uid(), patientId: pid, planId: first, planTitle: first ? title(first) : null, examinationId, unallocatedKurus: 0,
      allocations: rows.map((r) => ({ id: uid(), planId: r.planId, planTitle: title(r.planId), amountKurus: r.amountKurus, createdAt: now })),
      amountKurus: input.amountKurus, method: input.method, cardInstallments: card ? (input.cardInstallments ?? 1) : null,
      refund: !!input.refund, paidAt: input.paidAt, note: input.note || null, by: session!.fullName, createdAt: now, cancelledAt: null, cancelReason: null, createdByRole: session!.role };
    payDb.push(x);
    return payView(x);
  },
  async allocatePayment(id, allocations) {
    await sleep();
    needPerm('odeme:yaz');
    const x = payDb.find((p) => p.id === id);
    if (!x) throw new ApiError(404, 'Ödeme bulunamadı.');
    if (x.cancelledAt) throw new ApiError(409, 'İptal edilmiş ödeme tedaviye bağlanamaz.');
    const acc = demoLedger(x.patientId);
    checkAlloc(acc, x.refund, payView(x).unallocatedKurus, allocations);
    const now = new Date().toISOString();
    for (const r of allocations) x.allocations.push({ id: uid(), planId: r.planId, planTitle: acc.plans.find((p) => p.planId === r.planId)!.title, amountKurus: r.amountKurus, createdAt: now });
    if (!x.planId) Object.assign(x, { planId: allocations[0].planId, planTitle: x.allocations[x.allocations.length - allocations.length].planTitle });
    return payView(x);
  },
  async cancelPayment(id, reason) {
    await sleep();
    needPerm('odeme:yaz');
    if (reason.trim().length < 5) throw new ApiError(400, 'İptal gerekçesi en az 5 karakter', [{ field: 'reason', message: 'İptal gerekçesi en az 5 karakter' }]);
    const x = payDb.find((p) => p.id === id && !p.cancelledAt);
    if (!x) throw new ApiError(404, 'Ödeme bulunamadı ya da zaten iptal.');
    assertOpen(x.paidAt);
    Object.assign(x, { cancelledAt: new Date().toISOString(), cancelReason: reason.trim() });
    return payView(x);
  },
  async savePaymentPlan(planId, input) {
    await sleep();
    needPerm('odeme:yaz');
    const p = approvedPlans().find((x) => x.id === planId);
    if (!p) throw new ApiError(409, 'Ödeme planı yalnız onaylı tedavi planına yapılır.');
    const err = paymentPlanError(input, p.totalKurus);
    if (err) throw new ApiError(400, err);
    const items = [...input.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((x, i) => ({ id: uid(), no: i + 1, dueDate: x.dueDate, amountKurus: x.amountKurus, note: x.note ?? null, remindedAt: null }));
    ppDb.set(planId, { id: uid(), type: input.type, downKurus: input.downKurus, note: input.note ?? null, createdAt: new Date().toISOString(), items });
    return ppView(planId)!;
  },
  async paymentOverview(day) {
    await sleep(60);
    needPerm('odeme:oku');
    seedPayments();
    const t = clinicDate();
    const dues = dueList(addDays(t, INSTALLMENT_UPCOMING_DAYS));
    const d = day ?? t;
    const list = payDb.filter((x) => x.paidAt === d && !x.cancelledAt).map((x) => { const pt = findPatient(x.patientId); return { ...payView(x), patientName: `${pt.firstName} ${pt.lastName}` }; });
    const dayTotals: PaymentOverview['dayTotals'] = {};
    for (const x of list) dayTotals[x.method] = (dayTotals[x.method] ?? 0) + (x.refund ? -x.amountKurus : x.amountKurus);
    return { late: dues.filter((x) => x.lateDays > 0), upcoming: dues.filter((x) => x.lateDays === 0), day: d, dayTotals, dayPayments: list, closing: closeDb.get(d) ?? null };
  },
  async remindInstallment(id) {
    await sleep();
    needPerm('odeme:yaz');
    const it = [...ppDb.values()].flatMap((p) => p.items).find((i) => i.id === id);
    if (!it) throw new ApiError(404, 'Taksit bulunamadı.');
    it.remindedAt = new Date().toISOString();
    return { remindedAt: it.remindedAt };
  },
};

// ── Hatırlatmalar (DENT-17) — API kurallarının aynası ──
interface DemoOut extends OutboundMessageView { patientId: string; appointmentId: string | null; token: string | null; slotAt?: string; sendAfter?: number }
const outDb: DemoOut[] = [];
const recallSeed = (i: number): { lastVisit: string | null; open: number } => {
  const today = clinicDate();
  if (i < 17) return { lastVisit: addDays(today, -10), open: 0 };
  if (i % 4 === 1) return { lastVisit: addDays(addMonthsIso(today, -7), -i), open: 0 };
  if (i % 4 === 2) return { lastVisit: addMonthsIso(today, -14), open: 0 };
  if (i % 4 === 3) return { lastVisit: addDays(today, -45 - i), open: (i % 3) + 1 };
  return { lastVisit: addDays(today, -20), open: 0 };
};
function demoCandidates(): Record<RecallKind, RecallCandidate[]> {
  const today = clinicDate();
  const lists = { KONTROL_HATIRLATMA: [], YARIM_TEDAVI: [], UZUN_SURE: [], DOGUM_GUNU: [] } as Record<RecallKind, RecallCandidate[]>;
  patients.forEach((p, i) => {
    const s = recallSeed(i);
    const last = (k: RecallKind) => outDb.filter((o) => o.patientId === p.id && o.kind === k && o.status === 'GONDERILDI').map((o) => o.createdAt).sort().at(-1) ?? null;
    const c = (kind: RecallKind, detail: string | null): RecallCandidate => ({ patient: { id: p.id, name: `${p.firstName} ${p.lastName}`, phone: p.phone }, kind, lastVisit: s.lastVisit, detail, iys: p.marketingConsent, lastSentAt: last(kind) });
    if (i === 18 || i === 21 || (p.birthDate && p.birthDate.slice(5) === today.slice(5))) lists.DOGUM_GUNU.push(c('DOGUM_GUNU', null));
    if (i < 17) return;
    if (s.open) return void lists.YARIM_TEDAVI.push(c('YARIM_TEDAVI', `${s.open} kalem yapılmadı · ${i % 2 ? 'İmplant' : 'Kanal tedavisi'}`));
    const lv = s.lastVisit!;
    if (lv <= addMonthsIso(today, -RECALL_RULES.uzunSureAy)) lists.UZUN_SURE.push(c('UZUN_SURE', null));
    else if (lv <= addMonthsIso(today, -RECALL_RULES.kontrolAy)) lists.KONTROL_HATIRLATMA.push(c('KONTROL_HATIRLATMA', null));
  });
  return lists;
}
function demoDispatch(p: DemoPatient, kind: OutboundKind, extra: { appointmentId?: string; vars?: Record<string, string>; record?: boolean } = {}): { ok: boolean; reason?: string; token?: string } {
  let reason: string | undefined;
  let body: string | null = null;
  let channel: DemoOut['channel'] = null;
  if (MARKETING_EVENTS.includes(kind) && !p.marketingConsent) reason = 'Ticari ileti izni (İYS) yok';
  else {
    const tpls = msgDb.filter((m) => m.event === kind && m.active);
    const tpl = (channelDb.whatsapp.enabled && tpls.find((t) => t.channel === 'WHATSAPP')) || (channelDb.sms.enabled && tpls.find((t) => t.channel === 'SMS')) || null;
    if (!tpl) reason = 'Etkin kanal ya da şablon yok';
    else {
      channel = tpl.channel;
      body = renderMessage(tpl.body, { hasta: `${p.firstName} ${p.lastName}`, klinik: channelDb.clinicName, ...extra.vars });
      const ad = adIssues(body);
      if (ad.length) reason = `Şablon reklam kuralına aykırı: ${ad[0]}`;
      else if (namesDoctor(tpl.body, doctors.map((d) => d.name))) reason = NO_DOCTOR_IN_MESSAGE;
    }
  }
  const token = extra.appointmentId ? uid() + uid() + uid() : null;
  if (!reason || extra.record) {
    outDb.unshift({ id: uid(), patientId: p.id, patient: { id: p.id, name: `${p.firstName} ${p.lastName}` }, appointmentId: extra.appointmentId ?? null, token, kind, channel, status: reason ? 'ATLANDI' : 'GONDERILDI', error: reason ?? null, body, reply: null, by: extra.appointmentId ? null : session?.fullName ?? null, createdAt: new Date().toISOString() });
  }
  return { ok: !reason, reason, token: token ?? undefined };
}
/** API kuralı: hastaya mesaj gittiyse yeni saat beklemeyle sıraya alınır; bildiği saate dönülürse gönderilmez. */
function demoRescheduled(r: Row): 'PLANLANDI' | 'ONAYLANDI' {
  for (let i = outDb.length - 1; i >= 0; i--) if (outDb[i].appointmentId === r.id && outDb[i].status === 'BEKLIYOR') outDb.splice(i, 1);
  const known = outDb.find((o) => o.appointmentId === r.id && o.status === 'GONDERILDI');
  if (!known) return 'PLANLANDI';
  if (known.slotAt === r.startsAt) return known.reply === 'ONAY' ? 'ONAYLANDI' : 'PLANLANDI';
  const p = findPatient(r.patientId);
  outDb.unshift({ id: uid(), patientId: p.id, patient: { id: p.id, name: `${p.firstName} ${p.lastName}` }, appointmentId: r.id, token: null, slotAt: r.startsAt, sendAfter: Date.now() + RESCHEDULE_DELAY_MIN * 60_000, kind: 'RANDEVU_DEGISIKLIK', channel: null, status: 'BEKLIYOR', error: null, body: null, reply: null, by: session?.fullName ?? null, createdAt: new Date().toISOString() });
  return 'PLANLANDI';
}
function demoSendPending() {
  for (const q of outDb.filter((o) => o.status === 'BEKLIYOR' && o.sendAfter! <= Date.now())) {
    outDb.splice(outDb.indexOf(q), 1);
    const r = rows.find((x) => x.id === q.appointmentId);
    if (r && Date.parse(r.startsAt) > Date.now() && ['PLANLANDI', 'ONAYLANDI'].includes(r.status)) demoAppointmentMessage('RANDEVU_DEGISIKLIK', r);
  }
}
function demoAppointmentMessage(kind: OutboundKind, r: Row) {
  const local = new Date(Date.parse(r.startsAt) + 3 * 3_600_000).toISOString();
  const token = uid() + uid() + uid();
  demoDispatch(findPatient(r.patientId), kind, { appointmentId: r.id, record: true, vars: { tarih: `${local.slice(8, 10)}.${local.slice(5, 7)}.${local.slice(0, 4)}`, saat: local.slice(11, 16), link: `${location.origin}${location.pathname}#r/${token}` } });
  Object.assign(outDb[0], { token, slotAt: r.startsAt });
}
function demoReminders() {
  demoSendPending();
  const today = clinicDate();
  [today, addDays(today, 1), addDays(today, 2)].forEach(ensureDay);
  const now = Date.now();
  const until = now + channelDb.reminderHours * 3_600_000;
  for (const r of rows) {
    const t = new Date(r.startsAt).getTime();
    if (t <= now || t > until || !['PLANLANDI', 'ONAYLANDI'].includes(r.status) || outDb.some((o) => o.appointmentId === r.id && (o.status === 'BEKLIYOR' || o.slotAt === r.startsAt))) continue;
    demoAppointmentMessage('RANDEVU_HATIRLATMA', r);
  }
}
function byToken(token: string) {
  const o = outDb.find((x) => x.token === token && x.status === 'GONDERILDI');
  const r = o && rows.find((x) => x.id === o.appointmentId && x.startsAt === o.slotAt);
  if (!o || !r) throw new ApiError(404, 'Bağlantı geçersiz.');
  return { o, r };
}
const publicView = (token: string) => {
  const { o, r } = byToken(token);
  const p = findPatient(r.patientId);
  return { firstName: p.firstName, startsAt: r.startsAt, clinicName: channelDb.clinicName, reply: o.reply, closed: !o.reply && (new Date(r.startsAt).getTime() <= Date.now() || !['PLANLANDI', 'ONAYLANDI'].includes(r.status)) };
};

export const demoRecallApi: Pick<Api, 'recall' | 'sendRecall' | 'publicReminder' | 'answerReminder'> = {
  async recall() {
    await sleep();
    needPerm('hasta:oku');
    demoReminders();
    const now = Date.now();
    const until = now + (Math.max(channelDb.reminderHours, 24) + 24) * 3_600_000;
    const upcoming = rows
      .filter((r) => { const t = new Date(r.startsAt).getTime(); return t > now && t <= until; })
      .map((r) => {
        const o = outDb.find((x) => x.appointmentId === r.id);
        const p = findPatient(r.patientId);
        return { appointmentId: r.id, patient: { id: p.id, name: `${p.firstName} ${p.lastName}` }, doctor: doctors.find((d) => d.id === r.doctorId)!.name, startsAt: r.startsAt, status: r.status, sentAt: o?.createdAt ?? null, messageStatus: o?.status ?? null, reply: o?.reply ?? null, token: o?.status === 'GONDERILDI' ? o.token : null };
      })
      .filter((u) => ['PLANLANDI', 'ONAYLANDI'].includes(u.status) || u.reply === 'ERTELE')
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return { upcoming, lists: demoCandidates(), log: outDb.slice(0, 100).map(({ patientId: _p, appointmentId: _a, token: _t, ...o }) => o) };
  },
  async sendRecall(kind, patientIds) {
    await sleep();
    needPerm('randevu:yaz');
    const today = clinicDate();
    const allowed = new Map(demoCandidates()[kind].map((c) => [c.patient.id, c]));
    const res = { sent: 0, skipped: [] as { name: string; reason: string }[] };
    for (const id of patientIds) {
      const p = findPatient(id);
      const name = `${p.firstName} ${p.lastName}`;
      const c = allowed.get(id);
      const last = c?.lastSentAt;
      const recent = !c ? 'Listede değil' : !last ? null : kind === 'DOGUM_GUNU' ? (last.slice(0, 4) === today.slice(0, 4) ? 'Bu yıl gönderildi' : null) : last.slice(0, 10) > addDays(today, -RECALL_RULES.tekrarGun) ? `Son ${RECALL_RULES.tekrarGun} günde gönderildi` : null;
      if (recent) { res.skipped.push({ name, reason: recent }); continue; }
      const r = demoDispatch(p, kind);
      if (r.ok) res.sent++;
      else res.skipped.push({ name, reason: r.reason! });
    }
    return res;
  },
  async publicReminder(token) {
    await sleep();
    return publicView(token);
  },
  async answerReminder(token, reply: ReminderReply) {
    await sleep();
    const { o, r } = byToken(token);
    if (o.reply === reply) return publicView(token);
    if (o.reply || publicView(token).closed) throw new ApiError(409, 'Bu bağlantı artık kullanılamaz. Lütfen kliniği arayın.');
    o.reply = reply;
    r.status = reply === 'ONAY' ? 'ONAYLANDI' : 'IPTAL';
    return publicView(token);
  },
};

// ── Stok, cihaz ve sterilizasyon (DENT-18): API kurallarının aynası ─────────
type DemoLot = StockLotView;
type DemoItem = Omit<StockItemView, 'qty' | 'low' | 'expiry' | 'lots'>;
const stockItemDb: DemoItem[] = [];
const stockLotDb: DemoLot[] = [];
const stockMoveDb: (Omit<StockMoveView, 'item' | 'lot'> & { itemId: string; lotId: string | null })[] = [];
const deviceDb: (Omit<DeviceView, 'calibration' | 'maintenance'>)[] = [];
const cycleDb: (AutoclaveCycleView & { receipt?: Blob })[] = [];
const ncode = (s: string | null | undefined) => normCode(s);
function stockView(i: DemoItem): StockItemView {
  const today = dayOf(0);
  const lots = stockLotDb.filter((l) => l.itemId === i.id && l.qty > 0).map((l) => ({ ...l, expiry: dueState(l.expiryDate, today, EXPIRY_WARN_DAYS) }))
    .sort((a, b) => (a.expiryDate ?? '9').localeCompare(b.expiryDate ?? '9'));
  const qty = lots.reduce((n, l) => n + l.qty, 0);
  const usable = lots.filter((l) => l.expiry !== 'GECTI').reduce((n, l) => n + l.qty, 0);
  const rank = (s: DueState | null) => (s === 'GECTI' ? 3 : s === 'YAKIN' ? 2 : s === 'OK' ? 1 : 0);
  return { ...i, qty, low: isLowStock(usable, i.minQty), expiry: lots.reduce<DueState | null>((w, l) => (rank(l.expiry) > rank(w) ? l.expiry : w), null), lots };
}
const findItem = (id: string) => {
  const i = stockItemDb.find((x) => x.id === id);
  if (!i) throw new ApiError(404, 'Malzeme bulunamadı.');
  return i;
};
function deviceView(d: (typeof deviceDb)[number]): DeviceView {
  const t = dayOf(0);
  return { ...d, calibration: dueState(d.nextCalibration, t, DEVICE_WARN_DAYS), maintenance: dueState(d.nextMaintenance, t, DEVICE_WARN_DAYS), events: d.events.slice(0, 20) };
}
function moveView(m: (typeof stockMoveDb)[number]): StockMoveView {
  const i = findItem(m.itemId);
  const l = stockLotDb.find((x) => x.id === m.lotId);
  const { itemId: _i, lotId: _l, ...rest } = m;
  return { ...rest, item: { id: i.id, name: i.name, unit: i.unit }, lot: l ? { id: l.id, lotNo: l.lotNo, serialNo: l.serialNo, barcode: l.barcode } : null };
}
function addMove(itemId: string, lotId: string | null, type: StockMoveType, qty: number, note: string | null, patient: { id: string; name: string } | null = null) {
  stockMoveDb.unshift({ id: uid(), at: new Date().toISOString(), type, qty, itemId, lotId, patient, note, by: session!.fullName });
}
/** Seans kaydında: seçilen ya da okutulan lotu bulur (createSession kullanır). */
function demoResolveLots(items: { stockLotId?: string | null; lot?: string | null }[]) {
  const today = dayOf(0);
  const need = new Map<string, number>();
  return items.map((i) => {
    let l = i.stockLotId ? stockLotDb.find((x) => x.id === i.stockLotId) : undefined;
    if (i.stockLotId && !l) throw new ApiError(400, 'Seçilen stok lotu bulunamadı.');
    if (!l && ncode(i.lot)) {
      const hits = stockLotDb.filter((x) => x.qty > 0 && findItem(x.itemId).trackLots && [x.serialNo, x.barcode, x.lotNo].some((v) => v && ncode(v) === ncode(i.lot)));
      if (hits.length === 1) l = hits[0];
    }
    if (!l) return null;
    const it = findItem(l.itemId);
    if (l.expiryDate && l.expiryDate < today) throw new ApiError(400, `${it.name} (${l.serialNo ?? l.lotNo}) son kullanma tarihi geçmiş.`);
    need.set(l.id, (need.get(l.id) ?? 0) + 1);
    if (need.get(l.id)! > l.qty) throw new ApiError(409, `${it.name} stokta yok.`);
    return { lot: l, material: [it.name, it.brand].filter(Boolean).join(' · '), code: l.serialNo ?? l.lotNo ?? l.barcode ?? '' };
  });
}
function demoUseLots(uses: ReturnType<typeof demoResolveLots>, patientId: string) {
  const p = findPatient(patientId);
  for (const u of uses) if (u) {
    u.lot.qty -= 1;
    addMove(u.lot.itemId, u.lot.id, 'KULLANIM', -1, null, { id: p.id, name: `${p.firstName} ${p.lastName}` });
  }
}
{
  const today = dayOf(0);
  const add = (i: Omit<DemoItem, 'id' | 'active' | 'note' | 'orderedAt'>, lots: Omit<DemoLot, 'id' | 'itemId' | 'expiry' | 'receivedAt'>[]) => {
    const id = uid();
    stockItemDb.push({ id, active: true, note: null, orderedAt: null, ...i });
    for (const l of lots) stockLotDb.push({ id: uid(), itemId: id, receivedAt: dayOf(-20), expiry: null, ...l });
    return id;
  };
  add({ name: 'İmplant 4.1×10 mm', kind: 'IMPLANT', brand: 'Örnek Marka', unit: 'adet', minQty: 2, utsCode: '08680000000017', trackLots: true }, [
    { lotNo: 'L24A', serialNo: 'SN-1001', barcode: '0108680000000017SN1001', expiryDate: dayOf(400), qty: 1 },
    { lotNo: 'L24A', serialNo: 'SN-1002', barcode: '0108680000000017SN1002', expiryDate: dayOf(400), qty: 1 },
    { lotNo: 'L23C', serialNo: 'SN-0987', barcode: '0108680000000017SN0987', expiryDate: dayOf(40), qty: 1 },
  ]);
  add({ name: 'İmplant 3.5×11.5 mm', kind: 'IMPLANT', brand: 'Örnek Marka', unit: 'adet', minQty: 2, utsCode: '08680000000024', trackLots: true }, [
    { lotNo: 'L24B', serialNo: 'SN-2001', barcode: '0108680000000024SN2001', expiryDate: dayOf(380), qty: 1 },
  ]);
  add({ name: 'Kemik grefti 0.5 g', kind: 'GREFT', brand: 'Örnek Greft', unit: 'adet', minQty: 3, utsCode: null, trackLots: true }, [
    { lotNo: 'G-5521', serialNo: null, barcode: 'G5521', expiryDate: dayOf(-5), qty: 1 },
    { lotNo: 'G-5530', serialNo: null, barcode: 'G5530', expiryDate: dayOf(200), qty: 4 },
  ]);
  add({ name: 'Nitril eldiven (M)', kind: 'SARF', brand: null, unit: 'kutu', minQty: 10, utsCode: null, trackLots: false }, [{ lotNo: null, serialNo: null, barcode: null, expiryDate: null, qty: 6 }]);
  add({ name: 'Kompozit A2', kind: 'SARF', brand: 'Örnek', unit: 'şırınga', minQty: 4, utsCode: null, trackLots: false }, [{ lotNo: null, serialNo: null, barcode: null, expiryDate: null, qty: 12 }]);
  add({ name: 'Anestezik kartuş', kind: 'SARF', brand: null, unit: 'kutu', minQty: 5, utsCode: null, trackLots: false }, [{ lotNo: null, serialNo: null, barcode: null, expiryDate: null, qty: 9 }]);
  for (const l of stockLotDb) stockMoveDb.push({ id: uid(), at: `${l.receivedAt}T09:00:00.000Z`, type: 'GIRIS', qty: l.qty, itemId: l.itemId, lotId: l.id, patient: null, note: null, by: 'Selin Koç' });
  const dev = (d: Partial<(typeof deviceDb)[number]> & { name: string }) => {
    const v = { id: uid(), kind: null, serialNo: null, isAutoclave: false, calibrationMonths: null, lastCalibration: null, nextCalibration: null, maintenanceMonths: null, lastMaintenance: null, nextMaintenance: null, note: null, active: true, events: [], ...d };
    deviceDb.push(v);
    return v.id;
  };
  const oto = dev({ name: 'Otoklav 1', kind: 'B sınıfı otoklav', serialNo: 'OT-2291', isAutoclave: true, maintenanceMonths: 6, lastMaintenance: addMonths(today, -5), nextMaintenance: addMonths(today, 1), calibrationMonths: 12, lastCalibration: addMonths(today, -11), nextCalibration: dayOf(10) });
  dev({ name: 'Panoramik röntgen', kind: 'Görüntüleme', serialNo: 'PX-778', calibrationMonths: 12, lastCalibration: addMonths(today, -6), nextCalibration: addMonths(today, 6) });
  dev({ name: 'Kompresör', kind: 'Altyapı', maintenanceMonths: 3, lastMaintenance: addMonths(today, -4), nextMaintenance: addMonths(today, -1) });
  for (let n = 0; n < 6; n++) cycleDb.push({ id: uid(), device: { id: oto, name: 'Otoklav 1' }, date: dayOf(-Math.floor(n / 2)), cycleNo: String(1240 - n), program: '134 °C sargılı', temperatureC: 134, minutes: 18, result: n === 3 ? 'BASARISIZ' : 'BASARILI', sets: `Set ${n + 1}`, note: n === 3 ? 'Basınç düşük; tekrarlandı' : null, hasReceipt: false, by: 'Selin Koç', createdAt: `${dayOf(-Math.floor(n / 2))}T${10 + n}:00:00.000Z` });
}

export const demoStockApi: Pick<Api, 'stockOverview' | 'stockItems' | 'saveStockItem' | 'receiveStock' | 'adjustStock' | 'toggleOrdered' | 'stockOrders' | 'stockMoves' | 'stockLots' | 'devices' | 'saveDevice' | 'addDeviceEvent' | 'autoclaveCycles' | 'addAutoclaveCycle' | 'receiptBlob'> = {
  async stockOverview() {
    await sleep(50);
    needPerm('stok:yaz');
    const items = stockItemDb.filter((i) => i.active).map(stockView);
    const lots = items.flatMap((i) => i.lots);
    const devs = deviceDb.map(deviceView);
    return {
      low: items.filter((i) => i.low).length, expiring: lots.filter((l) => l.expiry === 'YAKIN').length, expired: lots.filter((l) => l.expiry === 'GECTI').length,
      devicesDue: devs.filter((d) => d.active && ((d.calibration && d.calibration !== 'OK') || (d.maintenance && d.maintenance !== 'OK'))).length,
      failedCycles: cycleDb.filter((c) => c.result === 'BASARISIZ' && c.date >= addMonths(dayOf(0), -1)).length,
    };
  },
  async stockItems(all) {
    await sleep(60);
    needPerm('stok:yaz');
    return stockItemDb.filter((i) => all || i.active).map(stockView).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'tr'));
  },
  async saveStockItem(input, id) {
    await sleep();
    needPerm('stok:yaz');
    const name = input.name.trim();
    if (name.length < 2) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'name', message: 'Malzeme adı gerekli' }]);
    if (stockItemDb.some((i) => i.name === name && i.id !== id)) throw new ApiError(409, 'Bu adla bir malzeme var.');
    const old = id ? findItem(id) : null;
    if (old && old.trackLots !== input.trackLots && stockView(old).qty > 0) throw new ApiError(409, 'Stokta ürün varken lot takibi değiştirilemez.');
    const v: DemoItem = { id: id ?? uid(), name, kind: input.kind, brand: input.brand?.trim() || null, unit: input.unit.trim() || 'adet', minQty: input.minQty, utsCode: input.utsCode?.trim() || null, trackLots: input.trackLots, active: input.active ?? true, note: input.note?.trim() || null, orderedAt: old?.orderedAt ?? null };
    if (old) Object.assign(old, v);
    else stockItemDb.push(v);
    return stockView(old ?? v);
  },
  async receiveStock(id, input) {
    await sleep();
    needPerm('stok:yaz');
    const it = findItem(id);
    const today = dayOf(0);
    const lotNo = input.lotNo?.trim() || null, serialNo = input.serialNo?.trim() || null, expiryDate = input.expiryDate || null;
    if (!(input.qty >= 1)) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'qty', message: 'Adet en az 1' }]);
    if (it.trackLots) {
      if (!lotNo && !serialNo) throw new ApiError(400, 'Lot ya da seri numarası gerekli.');
      if (!expiryDate) throw new ApiError(400, 'Son kullanma tarihi gerekli.');
      if (serialNo && input.qty !== 1) throw new ApiError(400, 'Seri numaralı üründe adet 1 olmalı.');
    }
    if (expiryDate && expiryDate < today) throw new ApiError(400, 'Son kullanma tarihi geçmiş ürün stoğa alınamaz.');
    if (serialNo && stockLotDb.some((l) => l.itemId === id && l.serialNo === serialNo)) throw new ApiError(409, 'Bu seri numarası zaten kayıtlı.');
    let l = serialNo ? undefined : stockLotDb.find((x) => x.itemId === id && x.lotNo === lotNo && !x.serialNo && x.expiryDate === expiryDate);
    if (l) {
      l.qty += input.qty;
      if (input.barcode) l.barcode = input.barcode.trim();
    } else {
      l = { id: uid(), itemId: id, lotNo, serialNo, barcode: input.barcode?.trim() || null, expiryDate, qty: input.qty, receivedAt: today, expiry: null };
      stockLotDb.push(l);
    }
    addMove(id, l.id, 'GIRIS', input.qty, input.note?.trim() || null);
    it.orderedAt = null;
    return stockView(it);
  },
  async adjustStock(id, input) {
    await sleep();
    needPerm('stok:yaz');
    const it = findItem(id);
    if (!input.delta) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'delta', message: 'Adet 0 olamaz' }]);
    if (input.note.trim().length < 2) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'note', message: 'Gerekçe gerekli' }]);
    if (input.type === 'IMHA' && input.delta > 0) throw new ApiError(400, 'İmhada adet düşülür.');
    let l = input.lotId ? stockLotDb.find((x) => x.id === input.lotId && x.itemId === id) : undefined;
    if (!input.lotId) {
      if (it.trackLots) throw new ApiError(400, 'Lot seçilmeli.');
      l = stockLotDb.filter((x) => x.itemId === id && !x.lotNo && !x.serialNo).sort((a, b) => b.qty - a.qty)[0];
      if (!l) stockLotDb.push((l = { id: uid(), itemId: id, lotNo: null, serialNo: null, barcode: null, expiryDate: null, qty: 0, receivedAt: dayOf(0), expiry: null }));
    }
    if (!l || l.qty + input.delta < 0) throw new ApiError(409, 'Stok eksiye düşemez ya da lot bu malzemeye ait değil.');
    l.qty += input.delta;
    addMove(id, l.id, input.type, input.delta, input.note.trim());
    return stockView(it);
  },
  async toggleOrdered(id) {
    await sleep(60);
    needPerm('stok:yaz');
    const it = findItem(id);
    it.orderedAt = it.orderedAt ? null : new Date().toISOString();
    return stockView(it);
  },
  async stockOrders() {
    await sleep(60);
    needPerm('stok:yaz');
    return stockItemDb.filter((i) => i.active).map(stockView).filter((i) => i.low).map((i) => ({ ...i, suggested: suggestedOrder(i.qty, i.minQty) }));
  },
  async stockMoves(q) {
    await sleep(60);
    needPerm('stok:yaz');
    const c = ncode(q.code);
    return stockMoveDb
      .filter((m) => !q.itemId || m.itemId === q.itemId)
      .filter((m) => {
        if (!c) return true;
        const l = stockLotDb.find((x) => x.id === m.lotId);
        return [l?.lotNo, l?.serialNo, l?.barcode].some((v) => v && ncode(v) === c) || ncode(findItem(m.itemId).utsCode) === c;
      })
      .slice(0, 300).map(moveView);
  },
  async stockLots() {
    await sleep(40);
    needPerm('stok:yaz');
    const today = dayOf(0);
    return stockLotDb
      .filter((l) => l.qty > 0 && (!l.expiryDate || l.expiryDate >= today))
      .map((l) => ({ l, i: findItem(l.itemId) }))
      .filter(({ i }) => i.active && i.trackLots)
      .map(({ l, i }) => ({ ...l, expiry: dueState(l.expiryDate, today, EXPIRY_WARN_DAYS), itemName: i.name, brand: i.brand, kind: i.kind }))
      .sort((a, b) => a.itemName.localeCompare(b.itemName, 'tr') || (a.expiryDate ?? '').localeCompare(b.expiryDate ?? ''));
  },
  async devices() {
    await sleep(60);
    needPerm('stok:yaz');
    return deviceDb.map(deviceView).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'tr'));
  },
  async saveDevice(input, id) {
    await sleep();
    needPerm('stok:yaz');
    const name = input.name.trim();
    if (name.length < 2) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'name', message: 'Cihaz adı gerekli' }]);
    if (deviceDb.some((d) => d.name === name && d.id !== id)) throw new ApiError(409, 'Bu adla bir cihaz var.');
    const old = id ? deviceDb.find((d) => d.id === id) : undefined;
    if (id && !old) throw new ApiError(404, 'Cihaz bulunamadı.');
    const v = {
      id: id ?? uid(), name, kind: input.kind?.trim() || null, serialNo: input.serialNo?.trim() || null, isAutoclave: input.isAutoclave,
      calibrationMonths: input.calibrationMonths ?? null, nextCalibration: input.nextCalibration || null, lastCalibration: old?.lastCalibration ?? null,
      maintenanceMonths: input.maintenanceMonths ?? null, nextMaintenance: input.nextMaintenance || null, lastMaintenance: old?.lastMaintenance ?? null,
      note: input.note?.trim() || null, active: input.active ?? true, events: old?.events ?? [],
    };
    if (old) Object.assign(old, v);
    else deviceDb.push(v);
    return deviceView(old ?? v);
  },
  async addDeviceEvent(id, input) {
    await sleep();
    needPerm('stok:yaz');
    const d = deviceDb.find((x) => x.id === id);
    if (!d) throw new ApiError(404, 'Cihaz bulunamadı.');
    if (input.date > dayOf(0)) throw new ApiError(400, 'İleri tarihli kayıt girilemez.');
    const cal = input.type === 'KALIBRASYON';
    const last = cal ? d.lastCalibration : d.lastMaintenance;
    if (!last || input.date >= last) {
      if (cal) Object.assign(d, { lastCalibration: input.date, nextCalibration: d.calibrationMonths ? addMonths(input.date, d.calibrationMonths) : d.nextCalibration });
      else Object.assign(d, { lastMaintenance: input.date, nextMaintenance: d.maintenanceMonths ? addMonths(input.date, d.maintenanceMonths) : d.nextMaintenance });
    }
    d.events = [{ id: uid(), type: input.type, date: input.date, note: input.note?.trim() || null, by: session!.fullName }, ...d.events].sort((a, b) => b.date.localeCompare(a.date));
    return deviceView(d);
  },
  async autoclaveCycles(q) {
    await sleep(60);
    needPerm('stok:yaz');
    return cycleDb.filter((c) => (!q.from || c.date >= q.from) && (!q.to || c.date <= q.to)).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).map(({ receipt: _r, ...c }) => c);
  },
  async addAutoclaveCycle(input, receipt) {
    await sleep();
    needPerm('stok:yaz');
    const d = deviceDb.find((x) => x.id === input.deviceId && x.active);
    if (!d || !d.isAutoclave) throw new ApiError(400, 'Otoklav geçerli değil.');
    if (!input.cycleNo.trim()) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'cycleNo', message: 'Çevrim no gerekli' }]);
    if (input.date > dayOf(0)) throw new ApiError(400, 'İleri tarihli çevrim girilemez.');
    if (cycleDb.some((c) => c.device.id === d.id && c.cycleNo === input.cycleNo.trim())) throw new ApiError(409, 'Bu çevrim numarası zaten kayıtlı.');
    if (receipt && !['image/jpeg', 'image/png', 'image/webp'].includes(receipt.type)) throw new ApiError(400, 'Fiş fotoğrafı JPEG, PNG ya da WebP olmalı.');
    const c = {
      id: uid(), device: { id: d.id, name: d.name }, date: input.date, cycleNo: input.cycleNo.trim(), program: input.program?.trim() || null, temperatureC: input.temperatureC ?? null, minutes: input.minutes ?? null,
      result: input.result, sets: input.sets?.trim() || null, note: input.note?.trim() || null, hasReceipt: !!receipt, by: session!.fullName, createdAt: new Date().toISOString(), receipt: receipt ?? undefined,
    };
    cycleDb.push(c);
    const { receipt: _r, ...v } = c;
    return v;
  },
  async receiptBlob(id) {
    await sleep(40);
    const c = cycleDb.find((x) => x.id === id);
    if (!c?.receipt) throw new ApiError(404, 'Fiş fotoğrafı yok.');
    return c.receipt;
  },
};


// ── Hasta portalı ve online randevu (DENT-20): API kurallarının aynası ──
/** Önizlemede her numara için kod 123456; oturum örnek hasta h0 ile açılır (ölçüm planı ve onamı olan hasta). */
const PORTAL_PID = 'h0';
let portalIn = false;
const requestDb: import('@dentclub/shared').AppointmentRequestView[] = [];
const needPortal = () => {
  if (!portalIn) throw new ApiError(401, 'Giriş yapmanız gerekiyor.');
  return findPatient(PORTAL_PID);
};
function portalPending(pid: string): import('@dentclub/shared').PortalConsentTodo[] {
  const st = consentStatusOf(pid);
  const out: import('@dentclub/shared').PortalConsentTodo[] = [];
  const g = tplDb.find((t) => t.kind === 'GENEL' && t.active);
  if (!st.general && g) out.push({ templateId: g.id, kind: 'GENEL', title: g.title, body: g.body, items: [] });
  for (const id of new Set(st.missing.map((m) => m.templateId!))) {
    const t = tplDb.find((x) => x.id === id)!;
    out.push({ templateId: t.id, kind: 'ISLEM', title: t.title, body: t.body, items: st.missing.filter((m) => m.templateId === id).map((m) => ({ planItemId: m.planItemId, tooth: m.tooth, name: m.name })) });
  }
  return out;
}
function portalHomeOf(): import('@dentclub/shared').PortalHome {
  const p = needPortal();
  const now = Date.now();
  if (!rows.some((r) => r.patientId === p.id && Date.parse(r.startsAt) > now)) {
    const d = addDays(clinicDate(), 2);
    rows.push({ id: uid(), patientId: p.id, doctorId: doctors[0].id, unitId: units[0].id, procedureId: procs[0].id, startsAt: `${d}T10:00:00+03:00`, endsAt: `${d}T10:30:00+03:00`, status: 'PLANLANDI', isEmergency: false, note: null });
  }
  const appts = rows.filter((r) => r.patientId === p.id && Date.parse(r.startsAt) > now - 90 * 86400_000).sort((a, b) => b.startsAt.localeCompare(a.startsAt)).slice(0, 30);
  return {
    patient: { id: p.id, firstName: p.firstName, lastName: p.lastName, minor: false },
    clinicName: channelDb.clinicName,
    appointments: appts.map((r) => ({ id: r.id, startsAt: r.startsAt, doctor: doctors.find((d) => d.id === r.doctorId)!.name, procedure: procs.find((x) => x.id === r.procedureId)?.name ?? null, status: r.status, canAnswer: Date.parse(r.startsAt) > now && ['PLANLANDI', 'ONAYLANDI'].includes(r.status) })),
    requests: requestDb.filter((r) => r.patientId === p.id).slice(0, 10),
    procedures: procs.map((x) => ({ id: x.id, name: x.name })),
    todo: { anamnesis: anamnesisDue(anamnesisDb.get(p.id)?.at(-1)?.at ?? null), consents: portalPending(p.id).length },
  };
}
function demoRequest(input: import('@dentclub/shared').AppointmentRequestInput, pid: string | null) {
  const today = clinicDate();
  if (!input.preferredDate || input.preferredDate < today || input.preferredDate > addDays(today, 90)) throw new ApiError(400, 'Tarih bugünden itibaren 90 gün içinde olmalı.');
  let who: { patientId: string | null; name: string; phone: string };
  if (pid) {
    const p = findPatient(pid);
    who = { patientId: pid, name: `${p.firstName} ${p.lastName}`, phone: p.phone };
  } else {
    const phone = normPhone(input.phone ?? '');
    if (!input.firstName?.trim() || !input.lastName?.trim() || !phone) throw new ApiError(400, 'Ad, soyad ve telefon gerekli.');
    const m = patients.filter((x) => x.phone === phone);
    who = { patientId: m.length === 1 ? m[0].id : null, name: `${input.firstName.trim()} ${input.lastName.trim()}`, phone };
  }
  if (requestDb.filter((r) => r.phone === who.phone && r.status === 'BEKLIYOR').length >= 3) throw new ApiError(429, 'Bekleyen talepleriniz var. Klinik sizi arayacak.');
  const r = { id: uid(), ...who, procedure: procs.find((x) => x.id === input.procedureTypeId)?.name ?? null, preferredDate: input.preferredDate, part: input.part, note: input.note.trim(), status: 'BEKLIYOR' as const, createdAt: new Date().toISOString() };
  requestDb.unshift(r);
  notifDb.unshift({ id: uid(), kind: 'RANDEVU_TALEBI', title: 'Online randevu talebi', body: `${who.name} · ${input.preferredDate.split('-').reverse().join('.')} ${REQUEST_PARTS[input.part]}`, link: 'hatirlatma', readAt: null, createdAt: r.createdAt });
  return r;
}
const portalAnamnesisOf = (pid: string) => {
  const last = anamnesisDb.get(pid)?.at(-1);
  return { data: last?.data ?? null, at: last?.at ?? null, due: anamnesisDue(last?.at ?? null) };
};
export const demoPortalApi: Pick<Api, 'portalRequestCode' | 'portalVerify' | 'portalSignedIn' | 'portalLogout' | 'portalHome' | 'portalReply' | 'portalRequest' | 'publicRequest' | 'portalPlans' | 'portalAnamnesis' | 'portalSaveAnamnesis' | 'portalConsents' | 'portalSignConsent' | 'portalAftercare' | 'appointmentRequests' | 'closeAppointmentRequest'> = {
  async portalRequestCode(phone) {
    await sleep();
    if (!normPhone(phone)) throw new ApiError(400, 'Telefon 5XX XXX XX XX biçiminde olmalı');
    return { sent: true };
  },
  async portalVerify(_phone, code) {
    await sleep();
    if (code !== '123456') throw new ApiError(400, 'Kod hatalı.');
    portalIn = true;
    return {};
  },
  portalSignedIn: () => portalIn,
  portalLogout() { portalIn = false; },
  async portalHome() { await sleep(); return portalHomeOf(); },
  async portalReply(id, reply) {
    await sleep();
    const p = needPortal();
    const r = rows.find((x) => x.id === id && x.patientId === p.id);
    if (!r) throw new ApiError(404, 'Randevu bulunamadı.');
    if (Date.parse(r.startsAt) <= Date.now() || !['PLANLANDI', 'ONAYLANDI'].includes(r.status)) throw new ApiError(409, 'Bu randevu için yanıt verilemiyor. Lütfen kliniği arayın.');
    r.status = reply === 'ONAY' ? 'ONAYLANDI' : 'IPTAL';
    return portalHomeOf();
  },
  async portalRequest(input) { await sleep(); return demoRequest(input, needPortal().id); },
  async publicRequest(input) { await sleep(); return demoRequest(input, null); },
  async portalPlans() {
    await sleep();
    const p = needPortal();
    return planDb.filter((x) => x.patientId === p.id && (x.status === 'TEKLIF' || x.status === 'ONAYLANDI')).map((x) => ({
      id: x.id, title: x.title, status: x.status, doctor: doctors.find((d) => d.id === x.doctorId)?.name ?? '',
      options: x.options.filter((o) => x.status !== 'ONAYLANDI' || o.id === x.chosenOptionId).map((o) => ({
        id: o.id, label: o.label, title: o.title, chosen: o.id === x.chosenOptionId,
        items: o.items.map((i) => ({ tooth: i.tooth, name: i.name, qty: i.qty, stage: i.stage, sessions: i.sessions, note: i.note })),
      })),
    }));
  },
  async portalAnamnesis() { await sleep(); return portalAnamnesisOf(needPortal().id); },
  async portalSaveAnamnesis(d) {
    await sleep();
    const p = needPortal();
    seedAnamnesis(p.id, d, new Date().toISOString(), 'Hasta (online)');
    return portalAnamnesisOf(p.id);
  },
  async portalConsents() {
    await sleep();
    const p = needPortal();
    return { pending: portalPending(p.id), signed: consentDb.filter((c) => c.patientId === p.id).map((c) => ({ id: c.id, title: c.title, signedAt: c.signedAt })) };
  },
  async portalSignConsent(input) {
    await sleep();
    const p = needPortal();
    const todo = portalPending(p.id).find((t) => t.templateId === input.templateId);
    if (!todo) throw new ApiError(403, 'Bu onam için imza beklenmiyor.');
    if (input.signerName.trim().length < 3) throw new ApiError(400, 'İmzalayanın adı gerekli');
    const t = tplDb.find((x) => x.id === input.templateId)!;
    const items = todo.items.filter((i) => !input.planItemIds.length || input.planItemIds.includes(i.planItemId));
    const all = planDb.flatMap((x) => x.options.flatMap((o) => o.items));
    consentDb.push({ id: uid(), patientId: p.id, templateId: t.id, kind: t.kind, title: t.title, templateVersion: t.version, body: t.body, aftercare: t.aftercare, items, keys: items.map((i) => ckey(all.find((a) => a.id === i.planItemId)?.priceItemId ?? null, i.tooth)), signerName: input.signerName.trim(), signerRelation: input.signerRelation, signedAt: new Date().toISOString(), takenBy: 'Hasta (online)', signature: input.signature });
    return this.portalConsents();
  },
  async portalAftercare() {
    await sleep();
    const p = needPortal();
    return consentDb.filter((c) => c.patientId === p.id && c.kind === 'ISLEM' && c.aftercare).sort((a, b) => b.signedAt.localeCompare(a.signedAt))
      .map((c) => ({ title: c.title, text: c.aftercare!, date: c.signedAt, teeth: c.items.map((i) => i.tooth).filter((x): x is number => x != null) }));
  },
  async appointmentRequests(status) {
    await sleep();
    needPerm('randevu:oku');
    return requestDb.filter((r) => !status || r.status === status);
  },
  async closeAppointmentRequest(id, status) {
    await sleep();
    needPerm('randevu:yaz');
    const r = requestDb.find((x) => x.id === id);
    if (!r) throw new ApiError(404, 'Talep bulunamadı.');
    if (r.status !== 'BEKLIYOR') throw new ApiError(409, 'Talep zaten kapatılmış.');
    r.status = status;
    return r;
  },
};

// ── Periodontal ve sadakat (DENT-24) — API kurallarının aynası ──
const perioDb: (PerioExamView & { patientId: string })[] = [];
{
  const sites = (a: number[], bop: number[] = []) => Object.fromEntries((['DB', 'B', 'MB', 'DL', 'L', 'ML'] as const).map((k, i) => [k, { pd: a[i], rec: i % 3 === 1 ? 1 : 0, bop: bop.includes(i), plaque: i === 0, sup: false }]));
  const teeth: PerioTeeth = {
    '16': { missing: false, mobility: 1, furcation: 1, sites: sites([5, 3, 6, 4, 3, 5], [0, 2]) },
    '11': { missing: false, mobility: null, furcation: null, sites: sites([2, 2, 3, 2, 2, 2]) },
    '26': { missing: false, mobility: null, furcation: null, sites: sites([4, 2, 3, 3, 2, 4], [5]) },
    '36': { missing: false, mobility: null, furcation: 2, sites: sites([3, 3, 4, 4, 3, 3], [3]) },
    '46': { missing: false, mobility: null, furcation: null, sites: sites([3, 2, 3, 3, 2, 3]) },
    '18': { missing: true, mobility: null, furcation: null, sites: {} },
  };
  perioDb.push({ id: uid(), patientId: 'h0', at: daysAgo(40), doctor: { id: 'd1', name: doctors[0].name }, note: 'Başlangıç ölçümü', teeth, summary: perioSummary(teeth) });
}
const loyaltyMovesDb: { id: string; patientId: string; points: number; reason: string; by: string; at: string; offerId: string | null }[] = [];
const loyaltyOffersDb: (LoyaltyOfferView & { patientId: string })[] = [];
loyaltyMovesDb.push({ id: uid(), patientId: 'h0', points: 50, reason: 'Tavsiye bonusu (yeni hasta getirdi)', by: 'Selin Koç', at: daysAgo(10), offerId: null });
function loyaltyOf(pid: string): LoyaltyView {
  const p = findPatient(pid);
  const net = payDb.filter((x) => x.patientId === pid && !x.cancelledAt).reduce((n, x) => n + (x.refund ? -x.amountKurus : x.amountKurus), 0);
  const moves = loyaltyMovesDb.filter((m) => m.patientId === pid).sort((a, b) => b.at.localeCompare(a.at));
  const earned = pointsFromKurus(net);
  const manual = moves.reduce((n, m) => n + m.points, 0);
  const balance = earned + manual;
  const { tier, next } = loyaltyTier(earned + moves.reduce((n, m) => n + Math.max(0, m.points), 0));
  const d = clinicDate();
  const last = rows.filter((r) => r.patientId === pid && r.status === 'GELDI' && new Date(r.startsAt) < new Date()).map((r) => new Date(r.startsAt).getTime()).sort((a, b) => b - a)[0];
  return {
    patientId: pid, earnedFromPayments: earned, manual, balance, tier, next,
    moves: moves.map(({ patientId: _p, offerId: _o, ...m }) => m),
    offers: loyaltyOffersDb.filter((o) => o.patientId === pid).sort((a, b) => b.at.localeCompare(a.at)).map(({ patientId: _p, ...o }) => ({ ...o, expired: o.status === 'ACIK' && o.validUntil < d })),
    suggestions: offerSuggestions({ tier, balance, birthdayMonth: !!p.birthDate && p.birthDate.slice(5, 7) === d.slice(5, 7), monthsSinceVisit: last ? Math.floor((Date.now() - last) / (30.44 * 86400_000)) : null }),
  };
}
const by = () => session?.fullName ?? '';

export const demoDent24Api: Pick<Api, 'perioExams' | 'createPerioExam' | 'loyalty' | 'addLoyaltyMove' | 'addLoyaltyOffer' | 'closeLoyaltyOffer'> = {
  async perioExams(pid) {
    await sleep(); findPatient(pid);
    return perioDb.filter((e) => e.patientId === pid).sort((a, b) => b.at.localeCompare(a.at)).map(({ patientId: _p, ...e }) => e);
  },
  async createPerioExam(pid, input) {
    await sleep(); requireDoctor(); findPatient(pid);
    const f = validatePerio(input.teeth);
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    const e = { id: uid(), patientId: pid, at: new Date().toISOString(), doctor: { id: session!.id, name: by() }, note: input.note?.trim() || null, teeth: input.teeth, summary: perioSummary(input.teeth) };
    perioDb.push(e);
    const { patientId: _p, ...v } = e;
    return v;
  },
  async loyalty(pid) {
    await sleep(); needPerm('odeme:oku');
    return loyaltyOf(pid);
  },
  async addLoyaltyMove(pid, input) {
    await sleep(); needPerm('odeme:yaz');
    const f: { field: string; message: string }[] = [];
    if (!Number.isInteger(input.points) || input.points === 0) f.push({ field: 'points', message: 'Puan sıfır olamaz' });
    if ((input.reason ?? '').trim().length < 2) f.push({ field: 'reason', message: 'Açıklama yazılmalı' });
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    const b = loyaltyOf(pid).balance;
    if (b + input.points < 0) throw new ApiError(400, 'Puan bakiyesi yetersiz.', [{ field: 'points', message: `Bakiye ${b} puan` }]);
    loyaltyMovesDb.push({ id: uid(), patientId: pid, points: input.points, reason: input.reason.trim(), by: by(), at: new Date().toISOString(), offerId: null });
    return loyaltyOf(pid);
  },
  async addLoyaltyOffer(pid, input) {
    await sleep(); needPerm('odeme:yaz');
    const f: { field: string; message: string }[] = [];
    if ((input.title ?? '').trim().length < 2) f.push({ field: 'title', message: 'Teklif başlığı yazılmalı' });
    if (input.discountPct != null && (!Number.isInteger(input.discountPct) || input.discountPct < 1 || input.discountPct > 100)) f.push({ field: 'discountPct', message: 'İndirim %1–100 olmalı' });
    if (input.discountPct && input.discountKurus) f.push({ field: 'discountKurus', message: 'Yüzde ya da tutar indiriminden yalnız biri girilir' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.validUntil ?? '')) f.push({ field: 'validUntil', message: 'Geçerlilik tarihi gerekli' });
    else if (input.validUntil < clinicDate()) f.push({ field: 'validUntil', message: 'Geçerlilik tarihi geçmiş olamaz' });
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    const b = loyaltyOf(pid).balance;
    if (input.points && b < input.points) throw new ApiError(400, 'Puan bakiyesi yetersiz.', [{ field: 'points', message: `Bakiye ${b} puan` }]);
    loyaltyOffersDb.push({ id: uid(), patientId: pid, title: input.title.trim(), discountPct: input.discountPct ?? null, discountKurus: input.discountKurus ?? null, points: input.points ?? null, validUntil: input.validUntil, status: 'ACIK', expired: false, note: input.note?.trim() || null, by: by(), at: new Date().toISOString(), closedAt: null });
    return loyaltyOf(pid);
  },
  async closeLoyaltyOffer(id, status) {
    await sleep(); needPerm('odeme:yaz');
    const o = loyaltyOffersDb.find((x) => x.id === id);
    if (!o) throw new ApiError(404, 'Teklif bulunamadı.');
    if (o.status !== 'ACIK') throw new ApiError(409, 'Teklif zaten kapatılmış.');
    if (status === 'KULLANILDI' && o.validUntil < clinicDate()) throw new ApiError(409, 'Teklifin süresi dolmuş.');
    if (status === 'KULLANILDI' && o.points) {
      if (loyaltyOf(o.patientId).balance < o.points) throw new ApiError(400, 'Puan bakiyesi yetersiz.');
      loyaltyMovesDb.push({ id: uid(), patientId: o.patientId, points: -o.points, reason: `Teklif kullanıldı: ${o.title}`, by: by(), at: new Date().toISOString(), offerId: o.id });
    }
    Object.assign(o, { status, closedAt: new Date().toISOString() });
    return loyaltyOf(o.patientId);
  },
};

export const demoApi: Api = {
  ...demoDent24Api,
  ...demoPortalApi,
  ...demoStockApi,
  ...demoRecallApi,
  ...demoSettingsApi,
  ...demoLabApi,
  ...demoRxApi,
  ...demoPaymentApi,
  async login(email) {
    await sleep();
    const u = DEMO_USERS.find((x) => x.email === email.trim().toLowerCase());
    if (!u) throw new ApiError(401, 'E-posta ya da şifre hatalı.');
    const st = staff.find((x) => x.email === u.email);
    if (st && !st.active) throw new ApiError(401, 'Hesabınız pasif. Yöneticiyle görüşün.');
    const role = (st?.role ?? u.role) as Role;
    session = { id: st?.id ?? u.email, fullName: st?.fullName ?? u.fullName, role, permissions: ROLE_PERMISSIONS[role] };
    return session;
  },
  async restore() {
    return session;
  },
  logout() {
    session = null;
  },
  async meta() {
    await sleep(60);
    return { units, doctors, procedureTypes: procs };
  },
  async listDay(date) {
    await sleep();
    ensureDay(date);
    return rows.filter((r) => clinicDate(new Date(r.startsAt)) === date).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(view);
  },
  async listRange(from, to) {
    await sleep();
    for (let d = from; d <= to; d = addDays(d, 1)) ensureDay(d);
    return rows
      .filter((r) => { const d = clinicDate(new Date(r.startsAt)); return d >= from && d <= to; })
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map(view);
  },
  async today() {
    const date = clinicDate();
    const list = await demoApi.listDay(date);
    const counts = Object.fromEntries(APPOINTMENT_STATUSES.map((s) => [s, 0])) as DashboardToday['counts'];
    for (const a of list) counts[a.status]++;
    counts.total = list.length;
    const nowIso = new Date().toISOString();
    return {
      date,
      counts,
      units: units.map((u) => {
        const a = list.find((x) => x.unit?.id === u.id && x.status === 'ODADA');
        return { id: u.id, name: u.name, busyWith: a?.patient.name ?? null, until: a?.endsAt ?? null };
      }),
      upcoming: list.filter((a) => (a.status === 'PLANLANDI' || a.status === 'ONAYLANDI') && a.endsAt > nowIso).slice(0, 8),
      waiting: list.filter((a) => a.status === 'GELDI'),
    };
  },
  async createAppointment(input: NewAppointment) {
    await sleep();
    const start = new Date(input.startsAt);
    const dur = input.durationMin ?? procs.find((p) => p.id === input.procedureTypeId)?.defaultDurationMin ?? 60;
    const end = new Date(start.getTime() + dur * 60_000);
    checkSlot({ doctorId: input.doctorId, unitId: input.unitId ?? null, start, end }, input.offShiftConfirmed || input.isEmergency);
    const r: Row = {
      id: uid(), patientId: input.patientId, doctorId: input.doctorId, unitId: input.unitId ?? null,
      procedureId: input.procedureTypeId ?? null, startsAt: start.toISOString(), endsAt: end.toISOString(),
      status: 'PLANLANDI', isEmergency: input.isEmergency, note: input.note || null,
    };
    rows.push(r);
    return view(r);
  },
  async moveAppointment(id, input) {
    await sleep(80);
    const r = rows.find((x) => x.id === id);
    if (!r) throw new ApiError(404, 'Randevu bulunamadı.');
    if (!MOVABLE_STATUSES.includes(r.status)) throw new ApiError(400, 'Yalnız planlanan ya da onaylanan randevu taşınabilir.');
    const start = new Date(input.startsAt ?? r.startsAt);
    const end = new Date(start.getTime() + (input.durationMin ? input.durationMin * 60_000 : Date.parse(r.endsAt) - Date.parse(r.startsAt)));
    const doctorId = input.doctorId ?? r.doctorId;
    checkSlot({ doctorId, unitId: r.unitId, start, end, exceptId: id }, input.offShiftConfirmed);
    const timeChanged = start.getTime() !== Date.parse(r.startsAt);
    Object.assign(r, { doctorId, startsAt: start.toISOString(), endsAt: end.toISOString() });
    if (timeChanged) {
      r.status = demoRescheduled(r);
    }
    return view(r);
  },
  async changeStatus(id, status, cancelReason) {
    await sleep(80);
    const r = rows.find((x) => x.id === id);
    if (!r) throw new ApiError(404, 'Randevu bulunamadı.');
    if (!APPOINTMENT_TRANSITIONS[r.status].includes(status)) throw new ApiError(400, 'Bu durum değişikliği yapılamaz.');
    if (status === 'IPTAL' && !cancelReason) throw new ApiError(400, 'İptal nedeni yazılmalı.');
    if (INACTIVE_STATUSES.includes(r.status) && !INACTIVE_STATUSES.includes(status)) {
      checkSlot({ doctorId: r.doctorId, unitId: r.unitId, start: new Date(r.startsAt), end: new Date(r.endsAt), exceptId: r.id }, true);
    }
    r.status = status;
    if (status === 'GELMEDI') patients.find((p) => p.id === r.patientId)!.noShowCount++;
    return view(r);
  },
  async searchPatients(q) {
    await sleep(80);
    const t = q.trim().toLocaleLowerCase('tr');
    if (t.length < 2) return [];
    const digits = t.replace(/\D/g, '');
    return patients
      .filter((p) =>
        digits.length >= 3
          ? p.phone.includes(digits)
          : t.split(/\s+/).every((w) => `${p.firstName} ${p.lastName}`.toLocaleLowerCase('tr').includes(w)),
      )
      .slice(0, 10)
      .map(summary);
  },
  async quickPatient(input) {
    await sleep();
    const fields: { field: string; message: string }[] = [];
    const ph = input.phone.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '');
    if (!input.firstName.trim()) fields.push({ field: 'firstName', message: 'Ad gerekli' });
    if (!input.lastName.trim()) fields.push({ field: 'lastName', message: 'Soyad gerekli' });
    if (ph.length !== 10) fields.push({ field: 'phone', message: 'Telefon 10 haneli olmalı (5XX XXX XX XX)' });
    if (input.nationalId && !/^\d{11}$/.test(input.nationalId)) fields.push({ field: 'nationalId', message: 'TC kimlik no 11 haneli olmalı' });
    if (!input.source) fields.push({ field: 'source', message: 'Hastanın kliniği nereden duyduğu seçilmeli' });
    if (fields.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', fields);
    const dupe = patients.find(
      (p) => (input.nationalId && p.nationalId === input.nationalId) || (p.phone === ph && p.lastName.toLocaleLowerCase('tr') === input.lastName.trim().toLocaleLowerCase('tr')),
    );
    if (dupe) throw new ApiError(409, 'Bu hasta zaten kayıtlı.', [], summary(dupe));
    const p = blankPatient({ firstName: input.firstName.trim(), lastName: input.lastName.trim(), phone: ph, nationalId: input.nationalId || null, source: input.source, referredBy: input.referredBy || null });
    patients.push(p);
    return summary(p);
  },
  async reports(period) {
    await sleep(120);
    const today = clinicDate();
    const mon = addDays(today, 1 - weekday(today));
    let buckets: { start: string; end: string; label: string }[];
    if (period === 'week') buckets = WD.map((label, i) => ({ start: addDays(mon, i), end: addDays(mon, i + 1), label }));
    else if (period === 'month') {
      buckets = [];
      for (let d = `${today.slice(0, 8)}01`; d.slice(0, 7) === today.slice(0, 7); d = addDays(d, 1)) buckets.push({ start: d, end: addDays(d, 1), label: String(Number(d.slice(8))) });
    } else buckets = Array.from({ length: 13 }, (_, i) => { const st = addDays(mon, (i - 12) * 7); return { start: st, end: addDays(st, 7), label: `${Number(st.slice(8))}.${Number(st.slice(5, 7))}` }; });
    const days: string[] = [];
    for (let d = buckets[0].start; d < buckets[buckets.length - 1].end; d = addDays(d, 1)) { days.push(d); ensureDay(d); }
    const live = rows.filter((r) => r.status !== 'IPTAL' && days.includes(clinicDate(new Date(r.startsAt))));
    const scale = period === 'week' ? 1 : period === 'month' ? 4 : 12;
    const base: [ReportSummary['sources'][number]['source'], number][] = [['KAPIDAN', 6], ['TAVSIYE', 4], ['INSTAGRAM', 3], ['TELEFON', 2], ['WHATSAPP', 1], ['WEB', 1]];
    const sources = base.map(([source, n]) => ({ source, count: n * scale }));
    const rates = [22, 19, 24, 18, 20, 16, 15, 12];
    return {
      period,
      from: at(buckets[0].start, '00:00'),
      to: at(buckets[buckets.length - 1].end, '00:00'),
      buckets: buckets.map((b) => ({ start: b.start, label: b.label, count: live.filter((r) => { const d = clinicDate(new Date(r.startsAt)); return d >= b.start && d < b.end; }).length, isCurrent: today >= b.start && today < b.end })),
      total: live.length,
      previousTotal: Math.round(live.length * 0.93),
      sources,
      newPatients: sources.reduce((n, x) => n + x.count, 0),
      noShow: rates.map((rate, i) => ({ weekStart: addDays(mon, (i - 7) * 7), rate })),
      doctors: doctors.filter((d) => session?.role !== 'GECE_HEKIMI' || d.id === session.id).map((d) => {
        const mine = live.filter((r) => r.doctorId === d.id);
        const shiftMin = days.reduce((n, day) => n + d.shifts.filter((x) => x.weekday === weekday(day)).reduce((m, x) => m + toMin(x.endsAt) - toMin(x.startsAt), 0), 0);
        const booked = mine.reduce((n, r) => n + (new Date(r.endsAt).getTime() - new Date(r.startsAt).getTime()) / 60000, 0);
        return { id: d.id, name: d.name, appointments: mine.length, occupancy: shiftMin ? Math.min(100, Math.round((booked / shiftMin) * 100)) : null };
      }).sort((a, b) => b.appointments - a.appointments),
    };
  },

  async reportDetail(from, to) {
    await sleep(120);
    needPerm('rapor:oku');
    seedPayments();
    const selfId = can('rapor:tum-hekimler') ? null : session!.id;
    const days: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) { days.push(d); if (days.length <= 120) ensureDay(d); }
    const now = Date.now();
    const appts = rows.filter((r) => r.status !== 'IPTAL' && (!selfId || r.doctorId === selfId) && days.includes(clinicDate(new Date(r.startsAt))));
    const newPts = patients.filter((p) => { const d = clinicDate(new Date(p.createdAt)); return d >= from && d <= to; });
    const daily = days.map((date) => {
      const a = appts.filter((r) => clinicDate(new Date(r.startsAt)) === date);
      return { date, appointments: a.length, completed: a.filter((r) => r.status === 'TAMAMLANDI').length, noShow: a.filter((r) => r.status === 'GELMEDI').length, newPatients: newPts.filter((p) => clinicDate(new Date(p.createdAt)) === date).length };
    });
    const src = new Map<ReportSummary['sources'][number]['source'], number>();
    for (const p of newPts) src.set(p.source, (src.get(p.source) ?? 0) + 1);
    const mine = planDb.filter((p) => !selfId || p.doctorId === selfId);
    const decided = mine.filter((p) => (p.status === 'ONAYLANDI' || p.status === 'REDDEDILDI') && p.decidedAt && clinicDate(new Date(p.decidedAt)) >= from && clinicDate(new Date(p.decidedAt)) <= to).map((p) => ({ ...planSummary(p), doctorId: p.doctorId }));
    const acc = decided.filter((p) => p.status === 'ONAYLANDI');
    const rej = decided.filter((p) => p.status === 'REDDEDILDI');
    const reasons = new Map<RejectReason, number>();
    for (const p of rej) reasons.set(p.rejectReason ?? 'DIGER', (reasons.get(p.rejectReason ?? 'DIGER') ?? 0) + 1);
    const docs = doctors.filter((d) => !selfId || d.id === selfId).map((d) => {
      const a = appts.filter((r) => r.doctorId === d.id);
      const missed = a.filter((r) => r.status === 'GELMEDI').length;
      return {
        id: d.id, name: d.name, role: d.role, appointments: a.length, completed: a.filter((r) => r.status === 'TAMAMLANDI').length, noShow: missed,
        noShowRate: percent(missed, a.filter((r) => new Date(r.startsAt).getTime() < now).length),
        accepted: acc.filter((p) => p.doctorId === d.id).length,
        rejected: rej.filter((p) => p.doctorId === d.id).length,
      };
    });
    const bal = new Map<string, { id: string; name: string; doctor: string | null; remainingKurus: number }>();
    for (const p of approvedPlans().filter((p) => !selfId || p.doctor.id === selfId)) {
      const b = bal.get(p.patient.id) ?? { id: p.patient.id, name: p.patient.name, doctor: p.doctor.name, remainingKurus: 0 };
      b.remainingKurus += p.totalKurus - planPaid(p.id);
      bal.set(p.patient.id, b);
    }
    if (!selfId) for (const b of bal.values()) b.remainingKurus -= demoLedger(b.id).advanceKurus;
    const open = [...bal.values()].filter((b) => b.remainingKurus > 0).sort((a, b) => b.remainingKurus - a.remainingKurus);
    const due = appts.filter((r) => new Date(r.startsAt).getTime() < now);
    const missed = due.filter((r) => r.status === 'GELMEDI').length;
    const out: ReportDetail = {
      from, to, daily, doctors: docs,
      sources: [...src].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
      offers: { accepted: acc.length, rejected: rej.length, pending: mine.filter((p) => p.status === 'TEKLIF').length, rate: percent(acc.length, decided.length), reasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count) },
      balance: { totalKurus: open.reduce((n, b) => n + b.remainingKurus, 0), patientCount: open.length, patients: open.slice(0, 50) },
      noShow: { due: due.length, missed, rate: percent(missed, due.length) },
      ops: selfId ? null : { unfinished: demoCandidates().YARIM_TEDAVI.length, lateLab: labOrderDb.filter((o) => o.status === 'LABDA' && o.dueDate < clinicDate()).length },
    };
    return out;
  },

  async listPatients({ q, page, pageSize = 20, filter }) {
    await sleep(100);
    const t = q.trim().toLocaleLowerCase('tr');
    const today = clinicDate();
    ensureDay(today);
    for (let i = -21; i <= 7; i++) ensureDay(addDays(today, i));
    const nowIso = new Date().toISOString();
    let list = patients.filter((p) => {
      if (t.length >= 2) {
        const digits = t.replace(/\D/g, '');
        const hit = digits.length >= 3 && /^[\d\s+()-]+$/.test(t)
          ? p.phone.includes(digits) || (p.nationalId ?? '').startsWith(digits)
          : t.split(/\s+/).every((w) => `${p.firstName} ${p.lastName} ${p.passportNo ?? ''}`.toLocaleLowerCase('tr').includes(w));
        if (!hit) return false;
      }
      if (filter === 'kvkk-eksik' && p.kvkk) return false;
      if (filter === 'bugun' && !rows.some((r) => r.patientId === p.id && r.status !== 'IPTAL' && clinicDate(new Date(r.startsAt)) === today)) return false;
      return true;
    });
    list = list.sort((a, b) => a.lastName.localeCompare(b.lastName, 'tr') || a.firstName.localeCompare(b.firstName, 'tr'));
    const items: PatientListItem[] = list.slice((page - 1) * pageSize, page * pageSize).map((p) => {
      const mine = rows.filter((r) => r.patientId === p.id);
      const done = mine.filter((r) => r.status === 'TAMAMLANDI').map((r) => r.startsAt).sort();
      const next = mine.filter((r) => (r.status === 'PLANLANDI' || r.status === 'ONAYLANDI') && r.startsAt > nowIso).map((r) => r.startsAt).sort();
      return {
        ...summary(p), birthDate: p.birthDate, kvkk: !!p.kvkk,
        lastVisit: done.at(-1) ?? null, nextVisit: next[0] ?? null, visitState: visitStateOf(todayStates(p.id)), alerts: alertsOf(p.id),
      };
    });
    return { items, total: list.length, page, pageSize };
  },
  async getPatient(id) {
    await sleep(100);
    return detailOf(findPatient(id));
  },
  async createPatient(input) {
    await sleep();
    const { value, fields } = validatePatient(input);
    if (fields.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', fields);
    if (value.institutionId && !canInst()) throw new ApiError(403, 'Kurum bilgisini yalnız yönetici girebilir.');
    assertUniqueId(value);
    const p = blankPatient(value);
    patients.push(p);
    return detailOf(p);
  },
  async updatePatient(id, input) {
    await sleep();
    const p = findPatient(id);
    const { value, fields } = validatePatient(input);
    if (fields.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', fields);
    if (value.institutionId && !canInst()) throw new ApiError(403, 'Kurum bilgisini yalnız yönetici girebilir.');
    assertUniqueId(value, id);
    Object.assign(p, value, canInst() ? {} : { institutionId: p.institutionId });
    return detailOf(p);
  },
  async kvkkConsent(id, input) {
    await sleep();
    const p = findPatient(id);
    if (!/^data:image\/png;base64,/.test(input.signature)) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'signature', message: 'İmza gerekli' }]);
    p.kvkk = { at: new Date().toISOString(), by: session?.fullName ?? '—', signature: input.signature };
    p.marketingConsent = input.marketingConsent;
    return detailOf(p);
  },
  async kvkkSignature(id) {
    await sleep(60);
    return { signature: findPatient(id).kvkk?.signature ?? null };
  },
  async institutions() {
    await sleep(80);
    if (!canInst()) throw new ApiError(403, 'Bu işlem için yetkiniz yok.');
    return institutionsDb
      .map((k): InstitutionView => ({ ...k, patientCount: patients.filter((p) => p.institutionId === k.id).length }))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'tr'));
  },
  async saveInstitution(input, id) {
    await sleep();
    if (!canInst()) throw new ApiError(403, 'Bu işlem için yetkiniz yok.');
    const name = input.name.trim();
    if (name.length < 2) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'name', message: 'Kurum adı gerekli' }]);
    if (institutionsDb.some((k) => k.id !== id && k.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) throw new ApiError(409, 'Bu adla bir kurum zaten var.');
    let k = institutionsDb.find((x) => x.id === id);
    if (id && !k) throw new ApiError(404, 'Kurum bulunamadı.');
    if (k) Object.assign(k, { name, note: input.note?.trim() || null, active: input.active });
    else institutionsDb.push((k = { id: uid(), name, note: input.note?.trim() || null, active: input.active }));
    return { ...k, patientCount: patients.filter((p) => p.institutionId === k!.id).length };
  },
async users() {
    await sleep(80);
    assertAdmin();
    const order = ['YONETICI', 'HEKIM', 'GECE_HEKIMI', 'ASISTAN'];
    return staff.map(pub).sort((a, b) => Number(b.active) - Number(a.active) || order.indexOf(a.role) - order.indexOf(b.role) || a.fullName.localeCompare(b.fullName, 'tr'));
  },
  async createUser(input) {
    await sleep();
    assertAdmin();
    const { email, phone } = validateUser(input, true);
    if (staff.some((u) => u.email === email)) throw new ApiError(409, 'Bu e-posta ile kayıtlı bir kullanıcı var.');
    const u = { id: uid(), fullName: input.fullName.trim(), email, phone, role: input.role, active: input.active, shifts: isDoctorRole(input.role) ? input.shifts : [], createdAt: new Date().toISOString(), password: input.password! };
    staff.push(u);
    syncDoctor(u);
    return pub(u);
  },
  async updateUser(id, input) {
    await sleep();
    assertAdmin();
    const u = staff.find((x) => x.id === id);
    if (!u) throw new ApiError(404, 'Kullanıcı bulunamadı.');
    const { email, phone } = validateUser(input, false);
    if (id === session!.id && (!input.active || input.role !== 'YONETICI')) throw new ApiError(400, 'Kendi hesabınızı pasifleştiremez ya da yöneticilikten çıkaramazsınız.');
    if (u.role === 'YONETICI' && u.active && (input.role !== 'YONETICI' || !input.active) && !staff.some((x) => x.id !== id && x.role === 'YONETICI' && x.active)) {
      throw new ApiError(400, 'Klinikte en az bir aktif yönetici kalmalı.');
    }
    if (staff.some((x) => x.id !== id && x.email === email)) throw new ApiError(409, 'Bu e-posta ile kayıtlı bir kullanıcı var.');
    Object.assign(u, { fullName: input.fullName.trim(), email, phone, role: input.role, active: input.active, shifts: isDoctorRole(input.role) ? input.shifts : [] });
    syncDoctor(u);
    return pub(u);
  },
  async resetPassword(id, password) {
    await sleep();
    assertAdmin();
    const u = staff.find((x) => x.id === id);
    if (!u) throw new ApiError(404, 'Kullanıcı bulunamadı.');
    if (password.length < 8) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'password', message: 'Şifre en az 8 karakter olmalı' }]);
    u.password = password;
  },
async anamnesis(pid) {
    await sleep(80);
    return anamnesisView(pid);
  },
  async anamnesisVersion(pid, v) {
    await sleep(60);
    const r = anamnesisDb.get(pid)?.find((x) => x.version === v);
    if (!r) throw new ApiError(404, 'Bu sürüm bulunamadı.');
    return { ...r };
  },
  async saveAnamnesis(pid, data) {
    await sleep();
    findPatient(pid);
    if (!session || !hasPermission(session.role, 'anamnez:yaz')) throw new ApiError(403, 'Bu işlem için yetkiniz yok.');
    const d: AnamnesisData = {
      ...EMPTY_ANAMNESIS, ...data,
      diseases: [...new Set(data.diseases)], allergies: [...new Set(data.allergies)], infections: [...new Set(data.infections)], medFlags: [...new Set(data.medFlags)],
      pregnancyWeek: data.pregnancy === 'GEBE' ? data.pregnancyWeek : null,
      cigarettesPerDay: data.smoking === 'YOK' ? null : data.cigarettesPerDay,
    };
    seedAnamnesis(pid, d, new Date().toISOString(), session.fullName);
    return anamnesisView(pid);
  },
  async overrideAlert(pid, reason) {
    await sleep();
    if (!session || !hasPermission(session.role, 'seans:onayla')) throw new ApiError(403, 'Uyarıyı yalnız hekim geçebilir.');
    if (reason.trim().length < 5) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'reason', message: 'Gerekçe en az 5 karakter olmalı' }]);
    overridesDb.push({ patientId: pid, userId: session.id, by: session.fullName, reason: reason.trim(), at: new Date().toISOString() });
    return anamnesisView(pid);
  },
async chart(pid) {
    await sleep(80);
    findPatient(pid);
    const c: DentalChartView = {
      records: records((r) => r.patientId === pid && !r.closedAt).sort((a, b) => a.tooth - b.tooth || a.at.localeCompare(b.at)),
      examinations: examDb.filter((e) => e.patientId === pid).sort((a, b) => b.at.localeCompare(a.at)).map(({ patientId: _p, ...e }) => e),
    };
    return c;
  },
  async toothHistory(pid, tooth) {
    await sleep(60);
    if (!isValidTooth(tooth)) throw new ApiError(400, 'Geçersiz FDI diş numarası.');
    return records((r) => r.patientId === pid && r.tooth === tooth).sort((a, b) => b.at.localeCompare(a.at));
  },
  async createExamination(pid, input) {
    await sleep();
    requireDoctor();
    findPatient(pid);
    const f: { field: string; message: string }[] = [];
    if (input.complaint.trim().length < 2) f.push({ field: 'complaint', message: 'Hastanın şikayeti yazılmalı' });
    if (input.findings.trim().length < 2) f.push({ field: 'findings', message: 'Muayene bulgusu yazılmalı' });
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    const recs = input.records.map((r, i) => checkRecord(r, i));
    const e = { id: uid(), patientId: pid, at: new Date().toISOString(), doctor: { id: session!.id, name: session!.fullName }, complaint: input.complaint.trim(), findings: input.findings.trim(), note: input.note?.trim() || null };
    examDb.push(e);
    for (const r of recs) toothDb.push({ id: uid(), patientId: pid, ...r, surfaces: r.surfaces as ToothRecordView['surfaces'], examinationId: e.id, by: session!.fullName, at: e.at, closedAt: null });
    return demoApi.examination(e.id);
  },
  async examination(id) {
    await sleep(60);
    const e = examDb.find((x) => x.id === id);
    if (!e) throw new ApiError(404, 'Muayene bulunamadı.');
    const { patientId: _p, ...rest } = e;
    return { ...rest, records: records((r) => r.examinationId === id) };
  },
  async addToothRecord(pid, input) {
    await sleep();
    requireDoctor();
    findPatient(pid);
    const r = checkRecord(input, null);
    const rec: DemoRecord = { id: uid(), patientId: pid, ...r, surfaces: r.surfaces as ToothRecordView['surfaces'], examinationId: null, by: session!.fullName, at: new Date().toISOString(), closedAt: null };
    toothDb.push(rec);
    const { patientId: _p, ...v } = rec;
    return v;
  },
  async closeToothRecord(id) {
    await sleep();
    requireDoctor();
    const r = toothDb.find((x) => x.id === id && !x.closedAt);
    if (!r) throw new ApiError(404, 'Açık diş kaydı bulunamadı.');
    r.closedAt = new Date().toISOString();
    const { patientId: _p, ...v } = r;
    return v;
  },
  async images(pid, tooth) {
    await sleep(80);
    findPatient(pid);
    return imageDb
      .filter((i) => i.patientId === pid && (!tooth || i.teeth.includes(tooth)))
      .sort((a, b) => b.takenAt.localeCompare(a.takenAt) || b.createdAt.localeCompare(a.createdAt))
      .map(({ patientId: _p, url: _u, ...i }) => i);
  },
  async uploadImage(pid, file, meta) {
    await sleep(300);
    findPatient(pid);
    if (!session || !hasPermission(session.role, 'hasta:yaz')) throw new ApiError(403, 'Bu işlem için yetkiniz yok.');
    if (file.size > IMAGE_MAX_BYTES) throw new ApiError(400, 'Dosya 25 MB sınırını aşıyor.');
    if (!(IMAGE_MIME as readonly string[]).includes(file.type)) throw new ApiError(400, 'Yalnız JPG, PNG ya da WEBP yüklenebilir. Cihaz yazılımından bu biçimlerde dışa aktarın.');
    if (meta.teeth.some((t) => !isValidTooth(t))) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'teeth', message: 'Diş numaraları FDI olmalı (ör. 36, 46)' }]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.takenAt)) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'takenAt', message: 'Çekim tarihi gerekli' }]);
    const url = await new Promise<string>((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => rej(new ApiError(400, 'Dosya okunamadı.'));
      fr.readAsDataURL(file);
    });
    const i = { id: uid(), patientId: pid, ...meta, teeth: [...new Set(meta.teeth)], note: meta.note?.trim() || null, mime: file.type, bytes: file.size, by: session.fullName, createdAt: new Date().toISOString(), url };
    imageDb.push(i);
    const { patientId: _p, url: _u, ...v } = i;
    return v;
  },
  async imageBlob(id) {
    const i = imageDb.find((x) => x.id === id);
    if (!i) throw new ApiError(404, 'Görüntü bulunamadı.');
    return (await fetch(i.url)).blob();
  },
  async priceList(all) {
    await sleep(60);
    needPerm('fiyat:oku');
    return priceDb.filter((p) => p.active || (all && can('ayar:yonet'))).sort((a, b) => a.category.localeCompare(b.category, 'tr') || a.name.localeCompare(b.name, 'tr')).map((p) => ({ ...p }));
  },
  async savePriceItem(input, id) {
    await sleep();
    assertAdmin();
    const name = input.name.trim();
    const f: { field: string; message: string }[] = [];
    if (name.length < 2) f.push({ field: 'name', message: 'İşlem adı gerekli' });
    if (input.category.trim().length < 2) f.push({ field: 'category', message: 'Kategori gerekli' });
    if (!Number.isInteger(input.priceKurus) || input.priceKurus < 0) f.push({ field: 'priceKurus', message: 'Fiyat negatif olamaz' });
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    if (priceDb.some((p) => p.id !== id && p.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) throw new ApiError(409, 'Bu adla bir işlem zaten var.');
    const v = { ...input, name, category: input.category.trim() };
    if (id) {
      const p = priceDb.find((x) => x.id === id);
      if (!p) throw new ApiError(404, 'İşlem bulunamadı.');
      Object.assign(p, v);
      return { ...p };
    }
    const p = { id: uid(), ...v };
    priceDb.push(p);
    return { ...p };
  },
  async patientPlans(pid) {
    await sleep(80);
    needPerm('plan:oku');
    findPatient(pid);
    return planDb.filter((p) => p.patientId === pid).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(planSummary);
  },
  async plans(status) {
    await sleep(80);
    needPerm('plan:oku');
    return planDb.filter((p) => p.status !== 'REVIZE' && (!status || p.status === status)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(planSummary);
  },
  async campaignPlans() {
    await sleep(80);
    needPerm('fiyat:oku');
    return planDb.filter((p) => p.status === 'REDDEDILDI' && p.rejectReason === 'FIYAT').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(planSummary);
  },
  async plan(id) {
    await sleep(60);
    needPerm('plan:oku');
    return planView(findPlan(id));
  },
  async createPlan(pid, input) {
    await sleep();
    needPerm('plan:yaz');
    findPatient(pid);
    assertDiscount(input, null);
    const options = buildOptions(input, new Map());
    const id = uid();
    const now = new Date().toISOString();
    const p: DemoPlan = { id, rootId: id, version: 1, patientId: pid, examinationId: input.examinationId !== undefined ? input.examinationId : lastExam(pid), doctorId: input.doctorId ?? session!.id, title: input.title.trim(), status: 'TASLAK', discountType: input.discountType, discountValue: input.discountValue, discountNote: input.discountNote?.trim() || null, options, chosenOptionId: null, rejectReason: null, rejectNote: null, decidedAt: null, decidedBy: null, createdAt: now, updatedAt: now };
    planDb.push(p);
    return planView(p);
  },
  async updatePlan(id, input) {
    await sleep();
    needPerm('plan:yaz');
    const cur = findPlan(id);
    if (cur.status === 'REVIZE') throw new ApiError(409, 'Bu plan eski bir sürüm; son sürümü düzenleyin.');
    assertDiscount(input, cur);
    const old = new Map(cur.options.flatMap((o) => o.items.map((i) => [i.priceItemId!, i.unitKurus] as const)));
    const options = buildOptions(input, old);
    const now = new Date().toISOString();
    const fields = { title: input.title.trim(), doctorId: input.doctorId ?? cur.doctorId, discountType: input.discountType, discountValue: input.discountValue, discountNote: input.discountNote?.trim() || null, options, updatedAt: now };
    if (cur.status === 'TASLAK' || cur.status === 'TEKLIF') {
      Object.assign(cur, fields);
      return planView(cur);
    }
    cur.status = 'REVIZE';
    const n: DemoPlan = { ...cur, ...fields, id: uid(), version: cur.version + 1, status: 'TEKLIF', chosenOptionId: null, rejectReason: null, rejectNote: null, decidedAt: null, decidedBy: null, createdAt: now };
    planDb.push(n);
    return planView(n);
  },
  async offerPlan(id) {
    await sleep();
    needPerm('plan:yaz');
    const p = findPlan(id);
    if (p.status !== 'TASLAK') throw new ApiError(409, 'Plan bu durumda değiştirilemez.');
    Object.assign(p, { status: 'TEKLIF', updatedAt: new Date().toISOString() });
    return planView(p);
  },
  async approvePlan(id, optionId) {
    await sleep();
    needPerm('plan:yaz');
    const p = findPlan(id);
    if (!p.options.some((o) => o.id === optionId)) throw new ApiError(400, 'Seçilen seçenek bu plana ait değil.');
    if (p.status !== 'TASLAK' && p.status !== 'TEKLIF') throw new ApiError(409, 'Plan bu durumda değiştirilemez. Değişiklik için planı düzenleyin; yeni sürüm açılır.');
    const now = new Date().toISOString();
    Object.assign(p, { status: 'ONAYLANDI', chosenOptionId: optionId, rejectReason: null, rejectNote: null, decidedAt: now, decidedBy: session!.fullName, updatedAt: now });
    return planView(p);
  },
  async rejectPlan(id, reason, note) {
    await sleep();
    needPerm('plan:yaz');
    const p = findPlan(id);
    if (!reason) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'reason', message: 'Ret nedeni seçilmeli' }]);
    if (p.status !== 'TASLAK' && p.status !== 'TEKLIF') throw new ApiError(409, 'Plan bu durumda değiştirilemez. Değişiklik için planı düzenleyin; yeni sürüm açılır.');
    const now = new Date().toISOString();
    Object.assign(p, { status: 'REDDEDILDI', rejectReason: reason as RejectReason, rejectNote: note?.trim() || null, chosenOptionId: null, decidedAt: now, decidedBy: session!.fullName, updatedAt: now });
    return planView(p);
  },
  async consentTemplates(all) {
    await sleep(60);
    return tplDb.filter((t) => t.active || (all && can('ayar:yonet'))).map((t) => ({ ...t, priceItemIds: [...t.priceItemIds] }));
  },
  async saveConsentTemplate(input, id) {
    await sleep();
    assertAdmin();
    const f: { field: string; message: string }[] = [];
    if (input.title.trim().length < 3) f.push({ field: 'title', message: 'Başlık gerekli' });
    if (input.body.trim().length < 20) f.push({ field: 'body', message: 'Onam metni gerekli' });
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    if (tplDb.some((t) => t.id !== id && t.title.toLocaleLowerCase('tr') === input.title.trim().toLocaleLowerCase('tr'))) throw new ApiError(409, 'Bu başlıkla bir şablon zaten var.');
    const v = { ...input, title: input.title.trim(), body: input.body.trim(), aftercare: input.aftercare?.trim() || null };
    if (id) {
      const t = tplDb.find((x) => x.id === id);
      if (!t) throw new ApiError(404, 'Şablon bulunamadı.');
      const changed = t.body !== v.body || t.aftercare !== v.aftercare || t.title !== v.title;
      Object.assign(t, v, { version: changed ? t.version + 1 : t.version });
      return { ...t };
    }
    const t = { id: uid(), ...v, version: 1 };
    tplDb.push(t);
    return { ...t };
  },
  async consents(pid) {
    await sleep(80);
    findPatient(pid);
    return consentDb.filter((c) => c.patientId === pid).sort((a, b) => b.signedAt.localeCompare(a.signedAt)).map(({ patientId: _p, signature: _s, keys: _k, ...c }) => c);
  },
  async consentStatus(pid) {
    await sleep(60);
    findPatient(pid);
    return consentStatusOf(pid);
  },
  async signConsent(pid, input) {
    await sleep();
    needPerm('onam:yaz');
    const p = findPatient(pid);
    const t = tplDb.find((x) => x.id === input.templateId && x.active);
    if (!t) throw new ApiError(400, 'Onam şablonu bulunamadı ya da pasif.');
    const f: { field: string; message: string }[] = [];
    if (input.signerName.trim().length < 3) f.push({ field: 'signerName', message: 'İmzalayanın adı gerekli' });
    if (!/^data:image\/png;base64,/.test(input.signature)) f.push({ field: 'signature', message: 'İmza gerekli' });
    if (f.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', f);
    if (isMinor(p.birthDate) && input.signerRelation === 'HASTA') throw new ApiError(400, 'Hasta 18 yaşından küçük: onamı veli ya da vasi imzalamalı.');
    const items = planDb.filter((x) => x.patientId === pid).flatMap((x) => x.options.flatMap((o) => o.items)).filter((i) => input.planItemIds.includes(i.id));
    if (items.length !== new Set(input.planItemIds).size) throw new ApiError(400, 'Seçilen tedavi kalemleri bu hastaya ait değil.');
    if (t.kind === 'ISLEM' && !items.length) throw new ApiError(400, 'İşlem onamı en az bir tedavi kalemine bağlanmalı.');
    const c: DemoConsent = {
      id: uid(), patientId: pid, templateId: t.id, kind: t.kind, title: t.title, templateVersion: t.version, body: t.body, aftercare: t.aftercare,
      items: items.map((i) => ({ planItemId: i.id, tooth: i.tooth, name: i.name })), keys: items.map((i) => ckey(i.priceItemId, i.tooth)),
      signerName: input.signerName.trim(), signerRelation: input.signerRelation, signedAt: new Date().toISOString(), takenBy: session!.fullName, signature: input.signature,
    };
    consentDb.push(c);
    const { patientId: _p, signature: _s, keys: _k, ...v } = c;
    return v;
  },
  async consentSignature(id) {
    await sleep(40);
    const c = consentDb.find((x) => x.id === id);
    if (!c) throw new ApiError(404, 'Onam bulunamadı.');
    return { signature: c.signature };
  },
  async sessions(pid) {
    await sleep(80);
    findPatient(pid);
    return sessionDb.filter((s) => s.patientId === pid).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).map(hideNote);
  },
  async createSession(pid, input) {
    await sleep();
    needPerm('seans:yaz');
    findPatient(pid);
    if (input.approve && !can('seans:onayla')) throw new ApiError(403, 'Seansı yalnız hekim onaylar.');
    if (input.satisfactionNote && !can('memnuniyet:oku')) throw new ApiError(403, 'Memnuniyet notunu yalnız hekim yazar.');
    if (!input.items.length) throw new ApiError(400, 'Girilen bilgiler geçersiz.', [{ field: 'items', message: 'Seansta yapılan en az bir işlem seçilmeli' }]);
    const allowed = new Map(planDb.filter((p) => p.patientId === pid && p.status === 'ONAYLANDI').flatMap((p) => (p.options.find((o) => o.id === p.chosenOptionId)?.items ?? []).map((i) => [i.id, i] as const)));
    if (input.items.some((i) => !allowed.has(i.planItemId))) throw new ApiError(400, 'Yalnız hastanın onaylı planındaki kalemler işaretlenebilir. Plan dışı işlem için önce planı revize edin.');
    const st = consentStatusOf(pid);
    const missing = st.missing.filter((m) => input.items.some((i) => i.planItemId === m.planItemId));
    if ((missing.length || !st.general) && !input.ackMissingConsent) {
      const what = [!st.general && 'genel onam', ...missing.map((m) => `${m.tooth ?? ''} ${m.name}`.trim())].filter(Boolean).join(', ');
      throw new ApiError(409, `Onam eksik: ${what}. İşleme başlamadan imzalatın ya da uyarıyı onaylayarak devam edin.`);
    }
    const doc = staff.find((u) => u.id === input.doctorId);
    if (!doc) throw new ApiError(400, 'Seansın hekimi geçerli değil.');
    const uses = demoResolveLots(input.items);
    const now = new Date().toISOString();
    const s: SessionView = {
      id: uid(), patientId: pid, doctor: { id: doc.id, name: doc.fullName }, date: input.date, durationMin: input.durationMin ?? null, note: input.note?.trim() || null,
      status: input.approve ? 'ONAYLANDI' : 'BEKLIYOR', enteredBy: session!.fullName, approvedBy: input.approve ? session!.fullName : null, approvedAt: input.approve ? now : null,
      satisfactionNote: input.satisfactionNote?.trim() || null, createdAt: now,
      items: input.items.map((i, n) => {
        const pi = allowed.get(i.planItemId)!;
        const u = uses[n];
        return { id: uid(), planItemId: pi.id, tooth: pi.tooth, name: pi.name, completed: i.completed, material: i.material?.trim() || u?.material || null, lot: u?.code || i.lot?.trim() || null, stockLotId: u?.lot.id ?? null, note: i.note?.trim() || null };
      }),
    };
    demoUseLots(uses, pid);
    sessionDb.push(s);
    return hideNote(s);
  },
  async approveSession(id, note) {
    await sleep();
    needPerm('seans:onayla');
    const s = sessionDb.find((x) => x.id === id);
    if (!s) throw new ApiError(404, 'Seans bulunamadı.');
    if (s.status === 'ONAYLANDI') throw new ApiError(409, 'Seans zaten onaylı.');
    Object.assign(s, { status: 'ONAYLANDI', approvedBy: session!.fullName, approvedAt: new Date().toISOString(), satisfactionNote: note?.trim() || s.satisfactionNote || null });
    return hideNote(s);
  },
  async progress(pid) {
    await sleep(60);
    findPatient(pid);
    const d = delaysOf(pid)[0];
    return { items: progressOf(pid).map(({ patientId: _p, decidedAt: _d, ...r }) => r), delay: d ? { planId: d.planId, planTitle: d.planTitle, stage: d.stage, days: d.days } : null };
  },
  async delayedTreatments() {
    await sleep(80);
    needPerm('plan:oku');
    return delaysOf();
  },
  async notifications() {
    await sleep(60);
    return { items: [...notifDb], unread: notifDb.filter((n) => !n.readAt).length };
  },
  async readNotifications(ids) {
    const now = new Date().toISOString();
    for (const n of notifDb) if (!n.readAt && (!ids || ids.includes(n.id))) n.readAt = now;
    return demoApi.notifications();
  },
  async pushKey() {
    return { publicKey: null };
  },
  async pushSubscribe() {},
};
seedPlans();
// örnek: bir hastanın genel onamı alınmış
consentDb.push({ id: uid(), patientId: 'h3', templateId: 't0', kind: 'GENEL', title: tplDb[0].title, templateVersion: 1, body: tplDb[0].body, aftercare: null, items: [], keys: [], signerName: `${findPatient('h3').firstName} ${findPatient('h3').lastName}`, signerRelation: 'HASTA', signedAt: daysAgo(12), takenBy: 'Selin Koç', signature: SAMPLE_SIGNATURE });
// örnek: 47 implant cerrahisi 45 gün önce yapıldı, kron aşaması bekliyor (gecikme uyarısı görünür)
{
  const p = planDb.find((x) => x.patientId === 'h0' && x.status === 'ONAYLANDI')!;
  const it = p.options[0].items.find((i) => i.stage === 1)!;
  sessionDb.push({ id: uid(), patientId: 'h0', doctor: { id: 'd2', name: 'Dt. Nazlı Alpdoğan' }, date: daysAgo(45).slice(0, 10), durationMin: 90, note: 'Cerrahi aşama sorunsuz.', status: 'ONAYLANDI', enteredBy: 'Selin Koç', approvedBy: 'Dt. Nazlı Alpdoğan', approvedAt: daysAgo(45), satisfactionNote: 'Hasta memnun, biraz kaygılıydı.', createdAt: daysAgo(45), items: [{ id: uid(), planItemId: it.id, tooth: it.tooth, name: it.name, completed: true, material: 'Straumann BLT 4.1×10 mm', lot: 'LOT 0M2K7', note: null }] });
}

// Bildirim örnekleri ve Nazlı Hanım'ın onayını bekleyen seans ve bildirimler
const notifDb: NotificationView[] = [
  { id: 'n1', kind: 'HASTA_GELDI', title: 'Hastanız geldi', body: `${findPatient('h6').firstName} ${findPatient('h6').lastName} · bekleme salonunda`, link: 'hastalar/h6', readAt: null, createdAt: new Date(Date.now() - 6 * 60_000).toISOString() },
  { id: 'n2', kind: 'SEANS_ONAY', title: 'Seans onayınızı bekliyor', body: `${findPatient('h0').firstName} ${findPatient('h0').lastName} · giren: Selin Koç`, link: 'hastalar/h0/seans', readAt: null, createdAt: new Date(Date.now() - 50 * 60_000).toISOString() },
  { id: 'n3', kind: 'YENI_RANDEVU', title: 'Yeni randevu', body: `${findPatient('h9').firstName} ${findPatient('h9').lastName} · yarın 14:00 · Protez prova`, link: 'hastalar/h9', readAt: daysAgo(0), createdAt: daysAgo(1) },
];
{
  const p = planDb.find((x) => x.patientId === 'h0' && x.status === 'ONAYLANDI')!;
  const it = p.options[0].items.find((i) => i.stage === 2) ?? p.options[0].items[0];
  sessionDb.push({ id: uid(), patientId: 'h0', doctor: { id: 'd2', name: 'Dt. Nazlı Alpdoğan' }, date: clinicDate(), durationMin: 40, note: 'Ölçü alındı, renk A2.', status: 'BEKLIYOR', enteredBy: 'Selin Koç', approvedBy: null, approvedAt: null, satisfactionNote: null, createdAt: new Date(Date.now() - 50 * 60_000).toISOString(), items: [{ id: uid(), planItemId: it.id, tooth: it.tooth, name: it.name, completed: false, material: null, lot: null, note: null }] });
}
