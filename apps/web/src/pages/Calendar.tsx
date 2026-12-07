import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TRANSITIONS,
  type AppointmentStatus,
  type AppointmentView,
  type MetaView,
} from '@dentclub/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { addDays, clinicDate, fromMin, hm, longDay, minutesOfDay, phone, toMin, weekday } from '../format';
import { useSession } from '../session';
import './calendar.css';

const PX = 2; // dakika başına piksel: 15 dk = 30 px
const SLOT = 15;

const ACTION_LABELS: Partial<Record<AppointmentStatus, string>> = {
  ONAYLANDI: 'Onaylandı',
  GELDI: 'Geldi',
  ODADA: 'Odaya al',
  TAMAMLANDI: 'Tamamlandı',
  GELMEDI: 'Gelmedi',
  PLANLANDI: 'Yeniden planla',
  IPTAL: 'İptal et',
};

interface Props {
  date: string;
  onDate(d: string): void;
  meta: MetaView | null;
  toneOf(doctorId: string): number | null;
  /** Değişince liste yeniden yüklenir (ör. yeni randevu eklendi). */
  version: number;
  onSlot(doctorId: string, startsAt: string): void;
  onNew(): void;
}

export function Calendar({ date, onDate, meta, toneOf, version, onSlot, onNew }: Props) {
  const { can } = useSession();
  const [list, setList] = useState<AppointmentView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AppointmentView | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(() => {
    api.listDay(date).then(setList, (e) => setError(e.message));
  }, [date]);

  useEffect(load, [load, version]);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const wd = weekday(date);
  const doctors = useMemo(() => {
    const all = meta?.doctors ?? [];
    const working = all.filter((d) => d.shifts.some((s) => s.weekday === wd));
    return working.length ? working : all;
  }, [meta, wd]);

  const [dayStart, dayEnd] = useMemo(() => {
    const ss = doctors.flatMap((d) => d.shifts.filter((s) => s.weekday === wd));
    const start = Math.min(8 * 60, ...ss.map((s) => toMin(s.startsAt)), ...list.map((a) => minutesOfDay(a.startsAt)));
    const end = Math.max(18 * 60, ...ss.map((s) => toMin(s.endsAt)), ...list.map((a) => minutesOfDay(a.startsAt) + 30));
    return [Math.floor(start / 60) * 60, Math.min(24 * 60, Math.ceil(end / 60) * 60)];
  }, [doctors, list, wd]);

  const hours = [];
  for (let m = dayStart; m < dayEnd; m += 60) hours.push(m);
  const height = (dayEnd - dayStart) * PX;
  const isToday = date === clinicDate(now);
  const nowMin = minutesOfDay(now.toISOString());

  function slotClick(e: React.MouseEvent<HTMLDivElement>, doctorId: string) {
    if (!can('randevu:yaz') || e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const min = dayStart + Math.floor(y / PX / SLOT) * SLOT;
    onSlot(doctorId, fromMin(min));
  }

  async function changeStatus(a: AppointmentView, status: AppointmentStatus) {
    let reason: string | undefined;
    if (status === 'IPTAL') {
      reason = (document.getElementById('cancel-reason') as HTMLInputElement | null)?.value.trim();
      if (!reason) {
        setError('İptal nedeni yazılmalı.');
        return;
      }
    }
    try {
      const updated = await api.changeStatus(a.id, status, reason);
      setSelected(updated);
      setError(null);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="page cal-page">
      <header className="page-head">
        <div>
          <h1>Takvim</h1>
          <p className="muted">{longDay(date)}</p>
        </div>
        <div className="row">
          <div className="daynav" role="group" aria-label="Gün seç">
            <button className="icon-btn small" onClick={() => onDate(addDays(date, -1))} aria-label="Önceki gün"><ChevronLeft size={16} strokeWidth={1.5} /></button>
            <button className="btn small" onClick={() => onDate(clinicDate())}>Bugün</button>
            <button className="icon-btn small" onClick={() => onDate(addDays(date, 1))} aria-label="Sonraki gün"><ChevronRight size={16} strokeWidth={1.5} /></button>
            <input type="date" value={date} onChange={(e) => e.target.value && onDate(e.target.value)} aria-label="Tarih" />
          </div>
          {can('randevu:yaz') && <button className="btn primary" onClick={onNew}><Plus size={16} strokeWidth={1.5} />Yeni randevu</button>}
        </div>
      </header>

      {error && <div className="alert" role="alert">{error}</div>}

      <div className="cal-wrap glass">
        <div className="cal" style={{ gridTemplateColumns: `56px repeat(${doctors.length}, minmax(180px, 1fr))` }}>
          <div className="cal-corner" />
          {doctors.map((d) => (
            <div key={d.id} className={`cal-head doc-${toneOf(d.id) ?? 1}`}>
              <span className="who"><Avatar name={d.name} tone={toneOf(d.id)} /><strong>{d.name}</strong></span>
              <small>
                {d.shifts.filter((s) => s.weekday === wd).map((s) => `${s.startsAt}–${s.endsAt === '00:00' ? '24:00' : s.endsAt}`).join(', ') || 'Vardiya yok'}
              </small>
            </div>
          ))}

          <div className="cal-times" style={{ height }}>
            {hours.map((m) => (
              <span key={m} style={{ top: (m - dayStart) * PX }}>{fromMin(m)}</span>
            ))}
          </div>

          {doctors.map((d) => {
            const shifts = d.shifts.filter((s) => s.weekday === wd);
            const mine = list.filter((a) => a.doctor.id === d.id);
            return (
              <div
                key={d.id}
                className={`cal-col doc-${toneOf(d.id) ?? 1} ${can('randevu:yaz') ? 'writable' : ''}`}
                style={{ height, backgroundSize: `100% ${60 * PX}px` }}
                onClick={(e) => slotClick(e, d.id)}
              >
                {offShift(shifts, dayStart, dayEnd).map(([s, e]) => (
                  <div key={s} className="cal-off" style={{ top: (s - dayStart) * PX, height: (e - s) * PX }} />
                ))}
                {mine.map((a) => {
                  const s = minutesOfDay(a.startsAt);
                  const e = Math.max(s + SLOT, minutesOfDay(a.endsAt) || 24 * 60);
                  const h = (e - s) * PX - 2;
                  const flag = a.isEmergency ? 'Acil' : a.patient.alerts[0] ?? (a.patient.noShowCount >= 2 ? 'Gelmeme riski' : null);
                  const overlaps = mine.some((b) => b !== a && b.startsAt < a.endsAt && b.endsAt > a.startsAt && b.status !== 'IPTAL');
                  return (
                    <button
                      key={a.id}
                      className={`blk st-${a.status} ${h < 56 ? 'short' : h < 84 ? 'compact' : ''} ${overlaps && a.isEmergency ? 'half' : ''} ${selected?.id === a.id ? 'sel' : ''}`}
                      style={{ top: (s - dayStart) * PX, height: h }}
                      onClick={() => setSelected(a)}
                      title={`${hm(a.startsAt)} ${a.patient.name}`}
                    >
                      <span className="blk-top">
                        <span className="blk-time"><i className="dot" aria-hidden="true" />{hm(a.startsAt)}–{hm(a.endsAt)}<span className="sr">, {APPOINTMENT_STATUS_LABELS[a.status]}</span></span>
                        {flag && (
                          <span className="blk-flag" title={a.patient.alerts.join(' · ') || flag}>
                            {a.patient.alerts.length > 0 && !a.isEmergency && <AlertTriangle size={11} strokeWidth={2} aria-hidden="true" />}
                            <span>{flag}</span>
                          </span>
                        )}
                      </span>
                      <strong>{a.patient.name}</strong>
                      <span className="blk-meta">{[a.procedure?.name, a.unit?.name].filter(Boolean).join(' · ')}</span>
                    </button>
                  );
                })}
                {isToday && nowMin >= dayStart && nowMin <= dayEnd && <div className="now" style={{ top: (nowMin - dayStart) * PX }} />}
              </div>
            );
          })}
        </div>
      </div>

      <ul className="legend" aria-label="Durum renkleri">
        {meta?.doctors.map((d) => (
          <li key={d.id} className="who"><Avatar name={d.name} tone={toneOf(d.id)} size="sm" />{d.name}</li>
        ))}
        {(['ONAYLANDI', 'GELDI', 'TAMAMLANDI', 'GELMEDI'] as const).map((s) => (
          <li key={s} className={`st-${s}`}><i className="dot" />{APPOINTMENT_STATUS_LABELS[s]}{s === 'GELDI' ? ' / Odada' : s === 'GELMEDI' ? ' / İptal' : ''}</li>
        ))}
        <li className="off-key"><i />Vardiya dışı</li>
      </ul>

      {selected && (
        <aside className="drawer glass" aria-label="Randevu ayrıntısı">
          <header>
            <h2>{selected.patient.name}</h2>
            <button className="icon-btn small" onClick={() => setSelected(null)} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          <span className={`status st-${selected.status}`}>{APPOINTMENT_STATUS_LABELS[selected.status]}</span>
          <dl>
            <dt>Saat</dt><dd>{hm(selected.startsAt)}–{hm(selected.endsAt)}</dd>
            <dt>İşlem</dt><dd>{selected.procedure?.name ?? '—'}</dd>
            <dt>Hekim</dt><dd><span className="who"><Avatar name={selected.doctor.name} tone={toneOf(selected.doctor.id)} size="sm" />{selected.doctor.name}</span></dd>
            <dt>Ünit</dt><dd>{selected.unit?.name ?? '—'}</dd>
            <dt>Telefon</dt><dd>{phone(selected.patient.phone)}</dd>
            {selected.note && (<><dt>Not</dt><dd>{selected.note}</dd></>)}
          </dl>
          {selected.patient.alerts.length > 0 && (
            <div className="alert" role="alert">
              <span><strong>Kritik uyarı:</strong> {selected.patient.alerts.join(' · ')}</span>
            </div>
          )}
          <a className="btn small" href={`#hastalar/${selected.patient.id}`}>Hasta kartını aç</a>
          {selected.patient.noShowCount >= 2 && (
            <div className="alert">Bu hasta daha önce {selected.patient.noShowCount} kez randevusuna gelmedi.</div>
          )}
          {can('randevu:yaz') && APPOINTMENT_TRANSITIONS[selected.status].length > 0 && (
            <div className="drawer-actions">
              {APPOINTMENT_TRANSITIONS[selected.status].includes('IPTAL') && (
                <div className="field">
                  <label htmlFor="cancel-reason">İptal nedeni (iptal için gerekli)</label>
                  <input id="cancel-reason" placeholder="Ör. hasta aradı, işi çıktı" />
                </div>
              )}
              <div className="row">
                {APPOINTMENT_TRANSITIONS[selected.status].map((s) => (
                  <button key={s} className={`btn small ${s === 'IPTAL' || s === 'GELMEDI' ? 'danger' : ''}`} onClick={() => changeStatus(selected, s)}>
                    {ACTION_LABELS[s]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      )}
    </section>
  );
}

/** Vardiya dışında kalan aralıklar (dakika). */
function offShift(shifts: MetaView['doctors'][number]['shifts'], dayStart: number, dayEnd: number): [number, number][] {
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
