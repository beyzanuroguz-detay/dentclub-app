import type { MetaView } from '@dentclub/shared';
import { addDays, at, toMin, weekday } from '../format';

type Shift = MetaView['doctors'][number]['shifts'][number];

/** Pazartesiden pazara, seçili günün haftası. */
export function weekDays(date: string): string[] {
  const monday = addDays(date, 1 - weekday(date));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Vardiya dışında kalan aralıklar (dakika). */
export function offShift(shifts: Pick<Shift, 'startsAt' | 'endsAt'>[], dayStart: number, dayEnd: number): [number, number][] {
  const on = shifts.map((s) => [toMin(s.startsAt), toMin(s.endsAt)] as const).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let cur = dayStart;
  for (const [s, e] of on) {
    if (s > cur) out.push([cur, Math.min(s, dayEnd)]);
    cur = Math.max(cur, e);
  }
  if (cur < dayEnd) out.push([cur, dayEnd]);
  return out.filter(([s, e]) => e > s);
}

/** Çakışan randevular yan yana: her kayda şerit numarası ve o kümedeki şerit sayısı. */
export function lanes<T extends { startsAt: string; endsAt: string }>(items: T[]): { item: T; lane: number; of: number }[] {
  const sorted = [...items].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const out: { item: T; lane: number; of: number }[] = [];
  let group: typeof out = [];
  let ends: string[] = [];
  let groupEnd = '';
  const flush = () => {
    for (const g of group) g.of = ends.length;
    out.push(...group);
    group = [];
    ends = [];
  };
  for (const item of sorted) {
    if (group.length && item.startsAt >= groupEnd) flush();
    let lane = ends.findIndex((e) => e <= item.startsAt);
    if (lane < 0) lane = ends.length;
    ends[lane] = item.endsAt;
    groupEnd = group.length && groupEnd > item.endsAt ? groupEnd : item.endsAt;
    group.push({ item, lane, of: 1 });
  }
  flush();
  return out;
}

/** Seçili günün ayı, pazartesiden başlayan tam haftalar hâlinde (komşu ay günleri dahil). */
export function monthGrid(date: string): string[] {
  const first = `${date.slice(0, 8)}01`;
  const start = addDays(first, 1 - weekday(first));
  const out: string[] = [];
  for (let d = start; out.length % 7 || d.slice(0, 7) <= date.slice(0, 7); d = addDays(d, 1)) out.push(d);
  return out;
}

/** n ay ileri/geri; hedef ayda o gün yoksa ayın son günü. */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Randevunun tamamı tek bir mesai aralığına sığıyor mu (API'deki kuralla aynı). */
export function inShift(shifts: Shift[], date: string, time: string, durationMin: number): boolean {
  const [h, m] = time.split(':').map(Number);
  const start = h * 60 + m;
  return shifts.some((s) => s.weekday === weekday(date) && (toMin(s.startsAt) % 1440) <= start && toMin(s.endsAt) >= start + durationMin);
}

/** Hekimin o gün vardiyası içindeki boş başlangıç saatleri ('HH:MM'); dolu randevularla çakışan ve geçmiş saatler çıkar. */
export function freeSlots(shifts: Shift[], date: string, durationMin: number, busy: { startsAt: string; endsAt: string }[], now = Date.now(), step = 15): string[] {
  const taken = busy.map((b) => [Date.parse(b.startsAt), Date.parse(b.endsAt)] as const);
  const out: string[] = [];
  for (const s of shifts.filter((x) => x.weekday === weekday(date))) {
    for (let m = toMin(s.startsAt) % 1440; m + durationMin <= toMin(s.endsAt); m += step) {
      const hhmm = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const a = Date.parse(at(date, hhmm));
      const b = a + durationMin * 60_000;
      if (a >= now && !taken.some(([x, y]) => x < b && y > a) && !out.includes(hhmm)) out.push(hhmm);
    }
  }
  return out.sort();
}
