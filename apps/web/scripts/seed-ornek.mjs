/**
 * Arayüzü denemek için örnek veri: hastalar, KVKK onayları, anamnez uyarıları ve bu haftanın randevuları.
 * Veritabanına doğrudan dokunmaz; çalışan API'ye normal kullanıcı isteği gönderir.
 *
 *   SEED_EMAIL=... SEED_PASSWORD=... pnpm --filter @dentclub/web seed:ornek
 *
 * Önce hekim, ünit ve işlem tipleri olmalı (SEED_DOCTORS=1 pnpm --filter @dentclub/api db:seed).
 * Yalnız yerel API'ye yazar. Kayıtlar "ORNEK-" pasaport numarasıyla işaretlidir; ikinci çalıştırma onları tekrar eklemez.
 */
const BASE = process.env.SEED_API_URL ?? 'http://localhost:4000/api';
const { SEED_EMAIL: email, SEED_PASSWORD: password } = process.env;

if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) {
  console.error(`Örnek veri yalnız yerel API'ye yazılır; verilen adres: ${BASE}`);
  process.exit(1);
}
if (!email || !password) {
  console.error('SEED_EMAIL ve SEED_PASSWORD gerekli (randevu ve hasta yazma yetkisi olan kullanıcı).');
  process.exit(1);
}

let token = '';
async function call(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data?.message ?? ''}`);
  return data;
}

/** Hata olsa da devam eder (ör. çakışan randevu). */
const attempt = (p) => p.catch((e) => (console.warn(`atlandı: ${e.message}`), null));

const PATIENTS = [
  ['Ada', 'Örnek', '1988-03-12', {}],
  ['Baran', 'Deneme', '1975-11-02', { diseases: ['DIYABET'] }],
  ['Ceren', 'Test', '1992-07-25', { pregnancy: 'GEBE', pregnancyWeek: 14 }],
  ['Deniz', 'Örnek', '1969-01-30', { diseases: ['KALP'], medFlags: ['KAN_SULANDIRICI'] }],
  ['Ekin', 'Deneme', '2001-09-14', {}],
  ['Feza', 'Test', '1983-05-06', { diseases: ['EPILEPSI', 'DIYABET'] }],
  ['Güney', 'Örnek', '1996-12-19', {}],
  ['Işık', 'Deneme', '1958-04-08', { diseases: ['KALP'] }],
];
const EMPTY = { diseases: [], diseasesOther: '', medications: '', medFlags: [], pregnancy: 'YOK', pregnancyWeek: null, infections: [], allergies: [], allergiesOther: '', surgeries: '', smoking: 'YOK', cigarettesPerDay: null, alcohol: 'YOK', notes: '' };
// 1x1 boş PNG: örnek imza
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const isoDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d);

token = (await call('/auth/login', { email, password })).token;
const meta = await call('/meta');
if (!meta.doctors.length) throw new Error('Hekim yok: önce API seed komutunu SEED_DOCTORS=1 ile çalıştırın.');

const patients = [];
for (const [i, [firstName, lastName, birthDate, anamnesis]] of PATIENTS.entries()) {
  const passportNo = `ORNEK-${String(i + 1).padStart(3, '0')}`;
  const found = await call(`/patients?q=${passportNo}`);
  if (found.length) {
    patients.push(found[0]);
    continue;
  }
  const p = await attempt(call('/patients', { firstName, lastName, birthDate, passportNo, nationality: 'Örnek', phone: `500000${String(i + 1).padStart(4, '0')}`, source: i % 2 ? 'TAVSIYE' : 'INSTAGRAM', note: 'Örnek kayıt' }));
  if (!p) continue;
  patients.push(p);
  if (i % 4 !== 3) await attempt(call(`/patients/${p.id}/kvkk`, { signature: SIGNATURE, marketingConsent: false }));
  if (Object.keys(anamnesis).length) await attempt(call(`/patients/${p.id}/anamnesis`, { ...EMPTY, ...anamnesis }));
}
if (!patients.length) throw new Error('Hiç hasta eklenemedi.');

// Bu haftanın pazartesisinden cumartesisine, her hekime vardiyasında iki randevu.
const today = new Date(`${isoDay(new Date())}T12:00:00+03:00`);
const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86_400_000);
let made = 0;
let n = 0;
for (let day = 0; day < 6; day++) {
  const date = isoDay(new Date(monday.getTime() + day * 86_400_000));
  if ((await call(`/appointments?date=${date}`)).some((a) => a.note === 'Örnek kayıt')) continue;
  for (const [d, doctor] of meta.doctors.entries()) {
    const shift = doctor.shifts.find((s) => s.weekday === day + 1);
    if (!shift) continue;
    for (const offset of [1, 3]) {
      const hour = String(Number(shift.startsAt.slice(0, 2)) + offset).padStart(2, '0');
      const a = await attempt(
        call('/appointments', {
          patientId: patients[n % patients.length].id,
          doctorId: doctor.id,
          unitId: meta.units[d % meta.units.length]?.id ?? null,
          procedureTypeId: meta.procedureTypes[n % meta.procedureTypes.length]?.id ?? null,
          startsAt: `${date}T${hour}:00:00+03:00`,
          note: 'Örnek kayıt',
        }),
      );
      n++;
      if (!a) continue;
      made++;
      if (n % 3 === 0) await attempt(call(`/appointments/${a.id}/status`, { status: 'ONAYLANDI' }, 'PATCH'));
    }
  }
}
console.log(`Bitti: ${patients.length} örnek hasta, ${made} yeni randevu.`);
