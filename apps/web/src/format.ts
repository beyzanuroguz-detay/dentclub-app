/** Tüm saatler klinik saatiyle (Europe/Istanbul, sabit UTC+3) gösterilir. */
export const TZ = 'Europe/Istanbul';
export const OFFSET = '+03:00';

const timeFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const isoDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export const hm = (iso: string | Date) => timeFmt.format(new Date(iso));
export const longDay = (date: string) => dayFmt.format(new Date(`${date}T12:00:00${OFFSET}`));
export const clinicDate = (d = new Date()) => isoDayFmt.format(d);

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00${OFFSET}`);
  d.setUTCDate(d.getUTCDate() + n);
  return clinicDate(d);
}

/** 1 = Pazartesi … 7 = Pazar */
export function weekday(date: string): number {
  const d = new Date(`${date}T12:00:00${OFFSET}`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Günün başından itibaren dakika (klinik saatiyle). */
export function minutesOfDay(iso: string): number {
  const [h, m] = hm(iso).split(':').map(Number);
  return h * 60 + m;
}

export const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h === 0 && m === 0 ? 24 * 60 : h * 60 + m;
};
export const fromMin = (min: number) =>
  `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export const at = (date: string, hhmm: string) => `${date}T${hhmm}:00${OFFSET}`;

export const phone = (p: string) => p.replace(/^(\d{3})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4');

/** Doğum tarihinden yaş. */
export function age(birthDate: string | null): number | null {
  if (!birthDate) return null;
  const b = new Date(`${birthDate}T12:00:00${OFFSET}`);
  const t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--;
  return a;
}

const shortDayFmt = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
export const shortDay = (iso: string | Date) => shortDayFmt.format(new Date(iso));

/** TC'yi listede maskeler: 123******01 */
export const maskTc = (tc: string | null) => (tc ? `${tc.slice(0, 3)}••••••${tc.slice(-2)}` : null);
