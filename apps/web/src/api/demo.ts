/**
 * Önizleme modu (VITE_DEMO=1): API olmadan, tarayıcıda örnek verilerle çalışır.
 * İş kuralları gerçek API ile aynıdır (vardiya, çakışma, durum akışı, mükerrer hasta).
 * Bütün isimler ve kayıtlar örnektir.
 */
import {
  APPOINTMENT_STATUSES,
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
  type Role,
  type StaffUser,
  type StaffUserInput,
  isDoctorRole,
  anamnesisDue,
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
  if (!v.nationalId && !v.passportNo) f.push({ field: 'nationalId', message: 'TC kimlik no ya da (yabancı hastada) pasaport no gerekli' });
  if (v.passportNo && !v.nationality) f.push({ field: 'nationality', message: 'Yabancı hastada uyruk gerekli' });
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


export const demoApi: Api = {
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
    if (!input.isEmergency) {
      const date = clinicDate(start);
      const s = minutesOfDay(start.toISOString());
      const e = s + dur;
      const doc = doctors.find((d) => d.id === input.doctorId)!;
      const inShift = doc.shifts.some((x) => x.weekday === weekday(date) && toMin(x.startsAt) <= s && toMin(x.endsAt) >= e);
      if (!inShift) throw new ApiError(400, 'Seçilen saat hekimin vardiyası dışında.');
      const live = rows.filter((r) => r.status !== 'IPTAL' && r.status !== 'GELMEDI' && new Date(r.startsAt) < end && new Date(r.endsAt) > start);
      if (live.some((r) => r.doctorId === input.doctorId)) throw new ApiError(409, 'Hekimin bu saatte başka randevusu var.');
      if (input.unitId && live.some((r) => r.unitId === input.unitId)) throw new ApiError(409, 'Ünit bu saatte dolu.');
    }
    const r: Row = {
      id: uid(), patientId: input.patientId, doctorId: input.doctorId, unitId: input.unitId ?? null,
      procedureId: input.procedureTypeId ?? null, startsAt: start.toISOString(), endsAt: end.toISOString(),
      status: 'PLANLANDI', isEmergency: input.isEmergency, note: input.note || null,
    };
    rows.push(r);
    return view(r);
  },
  async changeStatus(id, status, cancelReason) {
    await sleep(80);
    const r = rows.find((x) => x.id === id);
    if (!r) throw new ApiError(404, 'Randevu bulunamadı.');
    if (!APPOINTMENT_TRANSITIONS[r.status].includes(status)) throw new ApiError(400, 'Bu durum değişikliği yapılamaz.');
    if (status === 'IPTAL' && !cancelReason) throw new ApiError(400, 'İptal nedeni yazılmalı.');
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
};
