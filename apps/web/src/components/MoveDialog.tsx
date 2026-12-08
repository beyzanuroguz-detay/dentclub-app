import type { AppointmentView, MetaView } from '@dentclub/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../api';
import { clinicDate, fromMin, minutesOfDay } from '../format';
import { durationOf } from '../pages/moveRules';
import { MoveConfirm, type Target } from './MoveConfirm';
import { Portal } from './Portal';
import { DateInput, Select, TimeInput } from './ui';

interface Props {
  appointment: AppointmentView;
  onClose(): void;
  onMoved?(a: AppointmentView): void;
}

/** Sürüklemeden taşıma: dokunmatik ekran ve klavye için. */
export function MoveDialog({ appointment: a, onClose, onMoved }: Props) {
  const [doctors, setDoctors] = useState<MetaView['doctors']>([]);
  const [error, setError] = useState<string | null>(null);
  const [initial] = useState<Target>(() => ({
    date: clinicDate(new Date(a.startsAt)),
    time: fromMin(minutesOfDay(a.startsAt)),
    doctorId: a.doctor.id,
    durationMin: durationOf(a),
  }));
  const [target, setTarget] = useState(initial);
  const changed = (Object.keys(initial) as (keyof Target)[]).some((k) => initial[k] !== target[k]);
  const [asking, setAsking] = useState(false);
  const set = (patch: Partial<Target>) => setTarget((t) => ({ ...t, ...patch }));

  useEffect(() => {
    api.meta().then((m) => setDoctors(m.doctors), (e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setAsking(true);
  }

  return (
    <>
      <Portal>
        <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <form className="dialog narrow" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="mv-title">
            <header>
              <h2 id="mv-title">Randevuyu taşı</h2>
              <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
            </header>
            <p className="muted">{a.patient.name}</p>
            {error && <div className="alert" role="alert">{error}</div>}
            <div className="field">
              <label htmlFor="mv-doc">Hekim</label>
              <Select id="mv-doc" value={target.doctorId} onChange={(e) => set({ doctorId: e.target.value })}>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </div>
            <div className="field">
              <label htmlFor="mv-date">Tarih</label>
              <DateInput id="mv-date" value={target.date} onChange={(e) => set({ date: e.target.value })} required />
            </div>
            <div className="grid2 tight">
              <div className="field">
                <label htmlFor="mv-time">Saat</label>
                <TimeInput id="mv-time" step={900} value={target.time} onChange={(e) => set({ time: e.target.value })} required />
              </div>
              <div className="field">
                <label htmlFor="mv-dur">Süre (dk)</label>
                <input id="mv-dur" type="number" min={5} max={480} step={5} value={target.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })} required />
              </div>
            </div>
            <footer className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
              <button className="btn primary" disabled={!doctors.length || !changed}>Devam</button>
            </footer>
          </form>
        </div>
      </Portal>
      {asking && (
        <MoveConfirm
          appointment={a}
          target={target}
          doctors={doctors}
          onClose={() => setAsking(false)}
          onMoved={(m) => {
            onMoved?.(m);
            onClose();
          }}
        />
      )}
    </>
  );
}
