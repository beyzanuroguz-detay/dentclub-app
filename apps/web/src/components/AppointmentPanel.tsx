import { APPOINTMENT_STATUS_LABELS, APPOINTMENT_TRANSITIONS, MOVABLE_STATUSES, type AppointmentStatus, type AppointmentView } from '@dentclub/shared';
import { useState } from 'react';
import { api } from '../api';
import { hm, shortDay } from '../format';
import { notifyChanged, setPatientAppointment } from '../patientRoute';
import { useSession } from '../session';
import { MoveDialog } from './MoveDialog';

const ACTION_LABELS: Partial<Record<AppointmentStatus, string>> = {
  ONAYLANDI: 'Onaylandı',
  GELDI: 'Geldi',
  ODADA: 'Odaya al',
  TAMAMLANDI: 'Tamamlandı',
  GELMEDI: 'Gelmedi',
  PLANLANDI: 'Yeniden planla',
  IPTAL: 'İptal et',
};

/** Takvimden açılan randevunun ayrıntısı ve durum işlemleri. */
export function AppointmentPanel({ appointment: a }: { appointment: AppointmentView }) {
  const { can } = useSession();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const next = APPOINTMENT_TRANSITIONS[a.status];

  async function change(status: AppointmentStatus) {
    if (status === 'IPTAL' && !reason.trim()) return setError('İptal nedeni yazılmalı.');
    try {
      setPatientAppointment(await api.changeStatus(a.id, status, status === 'IPTAL' ? reason.trim() : undefined));
      setError(null);
      notifyChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="glass card appt-panel" aria-label="Randevu ayrıntısı">
      <div className="card-head">
        <h2>Randevu · {shortDay(a.startsAt)}</h2>
        <span className={`status st-${a.status}`}>{APPOINTMENT_STATUS_LABELS[a.status]}</span>
      </div>
      <dl>
        <div><dt>Saat</dt><dd>{hm(a.startsAt)}–{hm(a.endsAt)}</dd></div>
        <div><dt>İşlem</dt><dd>{a.procedure?.name ?? '—'}</dd></div>
        <div><dt>Hekim</dt><dd>{a.doctor.name}</dd></div>
        <div><dt>Ünit</dt><dd>{a.unit?.name ?? '—'}</dd></div>
        {a.note && <div><dt>Not</dt><dd>{a.note}</dd></div>}
      </dl>
      {error && <div className="alert" role="alert">{error}</div>}
      {can('randevu:yaz') && next.length > 0 && (
        <div className="cancel-row">
          {next.includes('IPTAL') && (
            <div className="field">
              <label htmlFor="cancel-reason">İptal nedeni (iptal için gerekli)</label>
              <input id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ör. hasta aradı, işi çıktı" />
            </div>
          )}
          <div className="row">
            {MOVABLE_STATUSES.includes(a.status) && <button className="btn small" onClick={() => setMoving(true)}>Taşı</button>}
            {next.map((s) => (
              <button key={s} className={`btn small ${s === 'IPTAL' || s === 'GELMEDI' ? 'danger' : ''}`} onClick={() => change(s)}>{ACTION_LABELS[s]}</button>
            ))}
          </div>
        </div>
      )}
      {moving && <MoveDialog appointment={a} onClose={() => setMoving(false)} onMoved={setPatientAppointment} />}
    </section>
  );
}
