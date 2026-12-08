import { INACTIVE_STATUSES, type AppointmentView } from '@dentclub/shared';

export interface Slot {
  id?: string;
  doctorId: string;
  unitId: string | null;
  /** ISO zaman */
  startsAt: string;
  durationMin: number;
}

export const durationOf = (a: { startsAt: string; endsAt: string }) => Math.round((Date.parse(a.endsAt) - Date.parse(a.startsAt)) / 60_000);

/** Aynı hekim ya da aynı ünit dolu mu (API'deki kuralla aynı). Doluysa gösterilecek cümle. */
export function findConflict(list: AppointmentView[], slot: Slot): string | null {
  const start = Date.parse(slot.startsAt);
  const end = start + slot.durationMin * 60_000;
  const busy = list.filter((a) => a.id !== slot.id && !INACTIVE_STATUSES.includes(a.status) && Date.parse(a.startsAt) < end && Date.parse(a.endsAt) > start);
  if (busy.some((a) => a.doctor.id === slot.doctorId)) return 'Hekimin bu saatte başka randevusu var.';
  if (slot.unitId && busy.some((a) => a.unit?.id === slot.unitId)) return 'Ünit bu saatte dolu.';
  return null;
}

/** Özel ada yönelme eki: "Alpdoğan'a", "Leylek'e", "Gece'ye". */
export function dative(name: string): string {
  const lower = name.toLocaleLowerCase('tr');
  const vowels = lower.match(/[aeıioöuü]/g);
  const suffix = vowels && 'aıou'.includes(vowels[vowels.length - 1]) ? 'a' : 'e';
  return `${name}'${/[aeıioöuü]$/.test(lower) ? 'y' : ''}${suffix}`;
}

// Okunuşa göre ek: saat başında saat sözcüğü, değilse dakikanın son sözcüğü belirler.
const HOUR_SUFFIX = ['a', 'e', 'ye', 'e', 'e', 'e', 'ya', 'ye', 'e', 'a', 'a', 'e', 'ye', 'e', 'e', 'e', 'ya', 'ye', 'e', 'a', 'ye', 'e', 'ye', 'e'];
const UNIT_SUFFIX = ['', 'e', 'ye', 'e', 'e', 'e', 'ya', 'ye', 'e', 'a'];
const TENS_SUFFIX = ['', 'a', 'ye', 'a', 'a', 'ye'];

/** "10:30'a", "12:00'ye", "09:15'e". */
export function dativeTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = m === 0 ? HOUR_SUFFIX[h] : m % 10 ? UNIT_SUFFIX[m % 10] : TENS_SUFFIX[m / 10];
  return `${hhmm}'${suffix}`;
}
