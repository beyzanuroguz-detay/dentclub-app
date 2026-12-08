import type { AppointmentView } from '@dentclub/shared';
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { at, clinicDate, fromMin, minutesOfDay } from '../format';
import { durationOf, findConflict } from './moveRules';

const SNAP = 15;
const LONG_PRESS_MS = 500;

export interface Drag {
  appointment: AppointmentView;
  mode: 'move' | 'resize';
  date: string;
  doctorId: string;
  /** Gün başından dakika */
  start: number;
  durationMin: number;
  conflict: string | null;
  /** İmleci izleyen kartın yeri */
  x: number;
  y: number;
  width: number;
}

interface Options {
  px: number;
  dayStart: number;
  dayEnd: number;
  byDay: Record<string, AppointmentView[]>;
  onDrop(d: Drag): void;
  onLongPress(a: AppointmentView): void;
}

const snap = (min: number) => Math.round(min / SNAP) * SNAP;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Sütun "data-day" ve (gün görünümünde) "data-doctor" taşır; hafta görünümünde hekim değişmez. */
function columnAt(x: number, y: number) {
  return document.elementsFromPoint(x, y).find((el) => el.classList.contains('cal-col')) as HTMLElement | undefined;
}

/** Fare ve kalemle sürükle-bırak ve süre uzatma; parmakla uzun basma. */
export function useCalendarDrag(options: Options) {
  const opt = useRef(options);
  opt.current = options;
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => () => stop.current?.(), []);

  /** Sürükleme ya da uzun basmadan sonra gelen tıklama çekmeceyi ya da yeni randevuyu açmasın. */
  function swallowClick(waitMs = 0) {
    const eat = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
    };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, true), waitMs);
  }

  function longPress(e: ReactPointerEvent, a: AppointmentView) {
    const { clientX, clientY } = e;
    const timer = setTimeout(() => {
      // Parmak kalkınca tıklama açılan menüye düşmesin; dokunmada tıklama biraz geç gelebilir.
      addEventListener('pointerup', () => swallowClick(400), { once: true, capture: true });
      opt.current.onLongPress(a);
      end();
    }, LONG_PRESS_MS);
    const move = (ev: PointerEvent) => Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > 8 && end();
    const end = () => {
      clearTimeout(timer);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    stop.current = end;
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>, a: AppointmentView) {
    if (e.pointerType === 'touch') return longPress(e, a);
    if (e.button !== 0) return;
    const mode = (e.target as HTMLElement).closest('.blk-grip') ? 'resize' : 'move';
    const card = e.currentTarget.getBoundingClientRect();
    const grabX = e.clientX - card.left;
    const grabY = e.clientY - card.top;
    const origin = { x: e.clientX, y: e.clientY };
    const originalStart = minutesOfDay(a.startsAt);
    let last = origin;
    let current: Drag | null = null;
    let scroller: ReturnType<typeof setInterval> | undefined;

    const update = () => {
      const { px, dayStart, dayEnd, byDay } = opt.current;
      // Süre uzatırken sütun değişmez.
      const col = mode === 'resize' ? document.querySelector<HTMLElement>(`.cal-col[data-appts~="${a.id}"]`) : columnAt(last.x, last.y);
      if (!col?.dataset.day) {
        current = null;
        return setDrag(null);
      }
      const offset = (last.y - col.getBoundingClientRect().top) / px;
      const date = col.dataset.day;
      const doctorId = col.dataset.doctor || a.doctor.id;
      const start = mode === 'resize' ? originalStart : clamp(snap(dayStart + offset - grabY / px), dayStart, dayEnd - durationOf(a));
      const durationMin = mode === 'resize' ? clamp(snap(dayStart + offset) - start, SNAP, Math.min(480, dayEnd - start)) : durationOf(a);
      const conflict = findConflict(byDay[date] ?? [], { id: a.id, doctorId, unitId: a.unit?.id ?? null, startsAt: at(date, fromMin(start)), durationMin });
      current = { appointment: a, mode, date, doctorId, start, durationMin, conflict, x: last.x - grabX, y: last.y - grabY, width: card.width };
      setDrag(current);
    };

    const move = (ev: PointerEvent) => {
      last = { x: ev.clientX, y: ev.clientY };
      if (!scroller) {
        if (Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y) < 4) return;
        document.body.classList.add(mode === 'resize' ? 'resizing' : 'dragging');
        // Kenara yaklaşınca takvim kayar.
        scroller = setInterval(() => {
          const wrap = document.querySelector('.cal-wrap');
          if (!wrap) return;
          const r = wrap.getBoundingClientRect();
          const dy = last.y > r.bottom - 40 ? 8 : last.y < r.top + 96 ? -8 : 0;
          const dx = last.x > r.right - 40 ? 8 : last.x < r.left + 96 ? -8 : 0;
          const before = wrap.scrollTop + wrap.scrollLeft;
          wrap.scrollBy(dx, dy);
          if (wrap.scrollTop + wrap.scrollLeft !== before) update();
        }, 16);
      }
      update();
    };
    const end = () => {
      clearInterval(scroller);
      document.body.classList.remove('dragging', 'resizing');
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', end);
      removeEventListener('keydown', esc, true);
      setDrag(null);
      stop.current = null;
    };
    const up = () => {
      const dropped = current;
      if (scroller) swallowClick();
      end();
      if (!dropped || dropped.conflict) return;
      const same = dropped.date === clinicDate(new Date(a.startsAt)) && dropped.doctorId === a.doctor.id && dropped.start === originalStart && dropped.durationMin === durationOf(a);
      if (!same) opt.current.onDrop(dropped);
    };
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      current = null;
      addEventListener('pointerup', () => swallowClick(), { once: true, capture: true });
      end();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', end);
    addEventListener('keydown', esc, true);
    stop.current = end;
  }

  return { drag, onPointerDown };
}
