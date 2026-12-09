import { APPOINTMENT_STATUS_LABELS, MOVABLE_STATUSES, type AppointmentView, type MetaView } from '@dentclub/shared';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { MoveConfirm } from '../components/MoveConfirm';
import { MoveDialog } from '../components/MoveDialog';
import { Portal } from '../components/Portal';
import { DateInput, Select } from '../components/ui';
import { addDays, at, clinicDate, fromMin, hm, longDay, minutesOfDay, shortDay, toMin, weekday } from '../format';
import { openPatient } from '../patientRoute';
import { useSession } from '../session';
import { addMonths, lanes, monthGrid, offShift, weekDays } from './calendarLayout';
import { durationOf } from './moveRules';
import { useCalendarDrag, type Drag } from './useCalendarDrag';
import './calendar.css';

const PX = 2; // dakika başına piksel: 15 dk = 30 px
const SLOT = 15;
const dayName = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'short', day: 'numeric' });
const monthName = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', month: 'long', year: 'numeric' });
const WEEKDAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const VIEWS = [['gun', 'Gün'], ['hafta', 'Hafta'], ['ay', 'Ay']] as const;

interface Props {
  date: string;
  onDate(d: string): void;
  meta: MetaView | null;
  toneOf(doctorId: string): number | null;
  /** Değişince liste yeniden yüklenir (ör. yeni randevu eklendi). */
  version: number;
  onSlot(date: string, doctorId: string | undefined, time: string): void;
  onNew(): void;
}

type View = (typeof VIEWS)[number][0];
const VIEW_KEY = 'dentclub.calendar.view';

function readView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return VIEWS.find(([id]) => id === v)?.[0] ?? 'gun';
  } catch {
    return 'gun';
  }
}

export function Calendar({ date, onDate, meta, toneOf, version, onSlot, onNew }: Props) {
  const { can } = useSession();
  const [view, setView] = useState<View>(readView);
  const [doctor, setDoctor] = useState('');
  const [byDay, setByDay] = useState<Record<string, AppointmentView[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const grid = useMemo(() => (view === 'ay' ? monthGrid(date) : []), [view, date]);
  // Ayda yalnız o ayın günleri gösterilir.
  const days = useMemo(() => (view === 'hafta' ? weekDays(date) : view === 'ay' ? grid.filter((d) => d.startsWith(date.slice(0, 7))) : [date]), [view, date, grid]);
  const key = days.join();

  useEffect(() => {
    let live = true;
    api.listRange(days[0], days[days.length - 1]).then(
      (r) => {
        if (!live) return;
        setByDay(Object.fromEntries(days.map((d) => [d, r.filter((a) => clinicDate(new Date(a.startsAt)) === d)])));
        setError(null);
      },
      (e) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [key, version]);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      /* depolama kapalıysa yalnız bu oturumda */
    }
  }, [view]);

  const wd = weekday(date);
  const all = meta?.doctors ?? [];
  const working = all.filter((d) => d.shifts.some((s) => s.weekday === wd));
  const doctors = working.length ? working : all;
  const weekDoctors = doctor ? all.filter((d) => d.id === doctor) : all;
  const shiftsOn = (day: string, list: typeof all) => list.flatMap((d) => d.shifts.filter((s) => s.weekday === weekday(day)));

  const shown = days.flatMap((d) => byDay[d] ?? []);
  const shifts = days.flatMap((d) => shiftsOn(d, view === 'gun' ? doctors : weekDoctors));
  const dayStart = Math.floor(Math.min(8 * 60, ...shifts.map((s) => toMin(s.startsAt)), ...shown.map((a) => minutesOfDay(a.startsAt))) / 60) * 60;
  const dayEnd = Math.min(24 * 60, Math.ceil(Math.max(18 * 60, ...shifts.map((s) => toMin(s.endsAt)), ...shown.map((a) => minutesOfDay(a.startsAt) + 30)) / 60) * 60);

  const hours: number[] = [];
  for (let m = dayStart; m < dayEnd; m += 60) hours.push(m);
  const height = (dayEnd - dayStart) * PX;
  const today = clinicDate(now);
  const nowMin = minutesOfDay(now.toISOString());

  const [dropped, setDropped] = useState<Drag | null>(null);
  const [pressed, setPressed] = useState<AppointmentView | null>(null);
  const [moving, setMoving] = useState<AppointmentView | null>(null);
  const { drag, onPointerDown } = useCalendarDrag({ px: PX, dayStart, dayEnd, byDay, onDrop: setDropped, onLongPress: setPressed });
  // Bırakıldıktan sonra onay beklerken hedef alan yerinde kalır.
  const target = drag ?? dropped;

  function slotClick(e: React.MouseEvent<HTMLDivElement>, day: string, doctorId: string | undefined) {
    if (!can('randevu:yaz') || e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    onDate(day);
    onSlot(day, doctorId, fromMin(dayStart + Math.floor(y / PX / SLOT) * SLOT));
  }

  const column = (day: string, key: string, list: AppointmentView[], on: typeof shifts, doctorId: string | undefined, className: string) => (
    <div
      key={key}
      className={`cal-col ${className} ${can('randevu:yaz') ? 'writable' : ''}`}
      data-day={day}
      data-doctor={view === 'gun' ? doctorId : undefined}
      data-appts={list.map((a) => a.id).join(' ')}
      style={{ height, backgroundSize: `100% ${60 * PX}px` }}
      onClick={(e) => slotClick(e, day, doctorId)}
    >
      {offShift(on, dayStart, dayEnd).map(([s, e]) => (
        <div key={s} className="cal-off" style={{ top: (s - dayStart) * PX, height: (e - s) * PX }} aria-hidden="true">
          {hours.filter((h) => h >= s && h < e).map((h) => (
            <span key={h} style={{ top: (h - s) * PX }}>{fromMin(h)}</span>
          ))}
        </div>
      ))}
      {lanes(list).map(({ item: a, lane, of }) => {
        const s = minutesOfDay(a.startsAt);
        const e = Math.max(s + SLOT, minutesOfDay(a.endsAt) || 24 * 60);
        const h = (e - s) * PX - 2;
        const flag = a.isEmergency ? 'Acil' : a.patient.alerts[0] ?? (a.patient.noShowCount >= 2 ? 'Gelmeme riski' : null);
        const movable = can('randevu:yaz') && MOVABLE_STATUSES.includes(a.status);
        return (
          <button
            key={a.id}
            className={`blk st-${a.status} doc-${toneOf(a.doctor.id) ?? 1} ${h < 56 ? 'short' : h < 84 ? 'compact' : ''} ${movable ? 'movable' : ''} ${target?.appointment.id === a.id ? 'lifted' : ''}`}
            style={{ top: (s - dayStart) * PX, height: h, left: `calc(${(lane / of) * 100}% + 4px)`, width: `calc(${100 / of}% - 8px)` }}
            onClick={() => openPatient(a.patient.id, null, a)}
            onPointerDown={movable ? (e) => onPointerDown(e, a) : undefined}
            onContextMenu={movable ? (e) => e.preventDefault() : undefined}
            title={`${hm(a.startsAt)} ${a.patient.name} · ${a.doctor.name} · ${APPOINTMENT_STATUS_LABELS[a.status]}`}
          >
            <span className="blk-top">
              <span className="blk-time">{hm(a.startsAt)}{view === 'gun' && `–${hm(a.endsAt)}`}<span className="sr">, {APPOINTMENT_STATUS_LABELS[a.status]}</span></span>
              {flag && view === 'gun' && (
                <span className="blk-flag" title={a.patient.alerts.join(' · ') || flag}>
                  {a.patient.alerts.length > 0 && !a.isEmergency && <AlertTriangle size={12} strokeWidth={1.25} aria-hidden="true" />}
                  <span>{flag}</span>
                </span>
              )}
              {view === 'hafta' && <i className={`doc-dot doc-${toneOf(a.doctor.id) ?? 1}`} aria-hidden="true" />}
            </span>
            <strong>{a.patient.name}</strong>
            <span className="blk-meta">{[a.procedure?.name, a.unit?.name].filter(Boolean).join(' · ')}</span>
            {movable && <span className="blk-grip" aria-hidden="true" />}
          </button>
        );
      })}
      {target && target.date === day && (view !== 'gun' || target.doctorId === doctorId) && (
        <div className={`cal-drop ${target.conflict ? 'bad' : ''}`} style={{ top: (target.start - dayStart) * PX, height: target.durationMin * PX }}>
          <span>{fromMin(target.start)}–{fromMin(target.start + target.durationMin)}</span>
          {target.conflict && <small>{target.conflict}</small>}
        </div>
      )}
      {day === today && nowMin >= dayStart && nowMin <= dayEnd && <div className="now" style={{ top: (nowMin - dayStart) * PX }} />}
    </div>
  );

  const move = (n: number) => onDate(view === 'ay' ? addMonths(date, n) : addDays(date, view === 'hafta' ? 7 * n : n));
  const unit = view === 'hafta' ? 'hafta' : view === 'ay' ? 'ay' : 'gün';
  const ofDay = (d: string) => (byDay[d] ?? []).filter((a) => !doctor || a.doctor.id === doctor);

  return (
    <section className="page cal-page">
      <header className="page-head">
        <div>
          <h1>Takvim</h1>
          <p className="muted">{view === 'gun' ? longDay(date) : view === 'ay' ? monthName.format(new Date(at(date, '12:00'))) : `${shortDay(at(days[0], '12:00'))} – ${shortDay(at(days[days.length - 1], '12:00'))}`}</p>
        </div>
        <div className="row">
          <div className="seg" role="group" aria-label="Görünüm">
            {VIEWS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
            ))}
          </div>
          <div className="daynav" role="group" aria-label="Tarih seç">
            <button className="icon-btn small" onClick={() => move(-1)} aria-label={`Önceki ${unit}`}><ChevronLeft size={16} strokeWidth={1.25} /></button>
            <button className="btn small" onClick={() => onDate(clinicDate())}>Bugün</button>
            <button className="icon-btn small" onClick={() => move(1)} aria-label={`Sonraki ${unit}`}><ChevronRight size={16} strokeWidth={1.25} /></button>
            <DateInput value={date} onChange={(e) => e.target.value && onDate(e.target.value)} aria-label="Tarih" />
          </div>
          {view !== 'gun' && (
            <Select value={doctor} onChange={(e) => setDoctor(e.target.value)} aria-label="Hekime göre süz">
              <option value="">Tüm hekimler</option>
              {all.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
          {can('randevu:yaz') && <button className="btn primary" onClick={onNew}><Plus size={16} strokeWidth={1.25} />Yeni randevu</button>}
        </div>
      </header>

      {error && <div className="alert" role="alert">{error}</div>}

      <div className="cal-wrap glass">
        {view === 'ay' ? (
          <div className="month">
            {WEEKDAYS.map((w) => <span key={w} className="month-wd">{w}</span>)}
            {grid.map((d) => {
              if (!d.startsWith(date.slice(0, 7))) return <span key={d} className="month-day out">{Number(d.slice(8))}</span>;
              const live = ofDay(d).filter((a) => a.status !== 'IPTAL');
              const who = all.filter((x) => live.some((a) => a.doctor.id === x.id));
              return (
                <button
                  key={d}
                  type="button"
                  className={`month-day ${d === date ? 'sel' : ''}`}
                  aria-current={d === today ? 'date' : undefined}
                  aria-label={`${longDay(d)}: ${live.length} randevu${who.length ? `, ${who.map((x) => x.name).join(', ')}` : ''}`}
                  onClick={() => {
                    onDate(d);
                    setView('gun');
                  }}
                >
                  <span className="month-no">{Number(d.slice(8))}{d === today && <><i className="today-dot" /><small>Bugün</small></>}</span>
                  {live.length > 0 && <span className="month-count">{live.length}<small> randevu</small></span>}
                  <span className="month-dots">{who.map((x) => <i key={x.id} className={`doc-dot doc-${toneOf(x.id) ?? 1}`} />)}</span>
                </button>
              );
            })}
          </div>
        ) : view === 'gun' ? (
          <div className="cal" style={{ gridTemplateColumns: `56px repeat(${doctors.length}, minmax(180px, 1fr))` }}>
            <div className="cal-corner" />
            {doctors.map((d) => (
              <div key={d.id} className={`cal-head doc-${toneOf(d.id) ?? 1}`}>
                <span className="who"><Avatar name={d.name} tone={toneOf(d.id)} /><strong>{d.name}</strong></span>
                <small>{d.shifts.filter((s) => s.weekday === wd).map((s) => `${s.startsAt}–${s.endsAt === '00:00' ? '24:00' : s.endsAt}`).join(', ') || 'Vardiya yok'}</small>
              </div>
            ))}
            <Times hours={hours} dayStart={dayStart} height={height} />
            {doctors.map((d) => column(date, d.id, (byDay[date] ?? []).filter((a) => a.doctor.id === d.id), d.shifts.filter((s) => s.weekday === wd), d.id, ''))}
          </div>
        ) : (
          <div className="cal week" style={{ gridTemplateColumns: '56px repeat(7, minmax(120px, 1fr))' }}>
            <div className="cal-corner" />
            {days.map((d) => (
              <div key={d} className={`cal-head day ${d === date ? 'sel' : ''}`}>
                <button type="button" onClick={() => onDate(d)} aria-pressed={d === date} aria-current={d === today ? 'date' : undefined}>
                  {dayName.format(new Date(at(d, '12:00')))}
                </button>
                <small>{d === today && <><i className="today-dot" aria-hidden="true" />Bugün · </>}{ofDay(d).length} randevu</small>
              </div>
            ))}
            <Times hours={hours} dayStart={dayStart} height={height} />
            {days.map((d) =>
              column(d, d, ofDay(d), shiftsOn(d, weekDoctors), doctor || undefined, d === date ? 'sel' : ''),
            )}
          </div>
        )}
      </div>

      <ul className="legend" aria-label="Renkler">
        {all.map((d) => (
          <li key={d.id} className="who"><Avatar name={d.name} tone={toneOf(d.id)} size="sm" />{d.name}</li>
        ))}
        {(['PLANLANDI', 'ONAYLANDI', 'GELDI', 'ODADA', 'TAMAMLANDI', 'GELMEDI'] as const).map((s) => (
          <li key={s} className={`st-${s}`}><i className="dot" />{APPOINTMENT_STATUS_LABELS[s]}{s === 'GELMEDI' ? ' / İptal' : ''}</li>
        ))}
        <li className="off-key"><i />Mesai dışı</li>
      </ul>

      {drag?.mode === 'move' && (
        <Portal>
          <div className={`blk drag-card st-${drag.appointment.status} ${drag.conflict ? 'bad' : ''}`} style={{ left: drag.x, top: drag.y, width: drag.width, minHeight: durationOf(drag.appointment) * PX - 2 }} aria-hidden="true">
            <span className="blk-time">{fromMin(drag.start)}–{fromMin(drag.start + drag.durationMin)}</span>
            <strong>{drag.appointment.patient.name}</strong>
            {drag.conflict && <span>{drag.conflict}</span>}
          </div>
        </Portal>
      )}
      {dropped && (
        <MoveConfirm
          appointment={dropped.appointment}
          target={{ date: dropped.date, time: fromMin(dropped.start), doctorId: dropped.doctorId, durationMin: dropped.durationMin }}
          doctors={all}
          onClose={() => setDropped(null)}
        />
      )}
      {pressed && (
        <Portal>
          <div className="dialog-back" onClick={(e) => e.target === e.currentTarget && setPressed(null)}>
            <div className="dialog confirm" role="dialog" aria-modal="true" aria-label={pressed.patient.name}>
              <h2>{pressed.patient.name} · {hm(pressed.startsAt)}</h2>
              <button type="button" className="btn primary" onClick={() => { setMoving(pressed); setPressed(null); }}>Taşı</button>
              <button type="button" className="btn" onClick={() => setPressed(null)}>Vazgeç</button>
            </div>
          </div>
        </Portal>
      )}
      {moving && <MoveDialog appointment={moving} onClose={() => setMoving(null)} />}
    </section>
  );
}

function Times({ hours, dayStart, height }: { hours: number[]; dayStart: number; height: number }) {
  return (
    <div className="cal-times" style={{ height }}>
      {hours.map((m) => (
        <span key={m} style={{ top: (m - dayStart) * PX }}>{fromMin(m)}</span>
      ))}
    </div>
  );
}
