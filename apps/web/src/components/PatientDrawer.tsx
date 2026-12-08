import {
  APPOINTMENT_STATUS_LABELS,
  formatTRY,
  PATIENT_VISIT_LABELS,
  PLAN_STATUS_LABELS,
  type AppointmentView,
  type ConsentStatus,
  type PatientDetail,
  type PlanSummary,
} from '@dentclub/shared';
import { AlertTriangle, ArrowRight, Phone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { age, hm, phone, shortDay } from '../format';
import { useSession } from '../session';
import { Portal } from './Portal';
import './drawer.css';

/** Genel Bakış'ta randevu satırından açılan hasta özeti (sağ çekmece). */
export function PatientDrawer({ patientId, appointment, onClose }: { patientId: string; appointment?: AppointmentView; onClose(): void }) {
  const { can } = useSession();
  const [p, setP] = useState<PatientDetail | null>(null);
  const [plans, setPlans] = useState<PlanSummary[] | null>(null);
  const [consent, setConsent] = useState<ConsentStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setP(null);
    api.getPatient(patientId).then(setP, (e) => setError(e.message));
    if (can('plan:oku')) api.patientPlans(patientId).then(setPlans, () => {});
    api.consentStatus(patientId).then(setConsent, () => {});
  }, [patientId]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);

  const nowIso = new Date().toISOString();
  const upcoming = p?.appointments.filter((a) => a.startsAt >= nowIso && a.status !== 'IPTAL' && a.id !== appointment?.id).reverse().slice(0, 3) ?? [];
  const past = p?.appointments.filter((a) => a.startsAt < nowIso && a.status === 'TAMAMLANDI').slice(0, 3) ?? [];
  const activePlans = plans?.filter((x) => x.status === 'TEKLIF' || x.status === 'ONAYLANDI' || x.status === 'TASLAK') ?? [];
  const missing = consent ? (consent.general ? 0 : 1) + consent.missing.length : 0;
  const years = p ? age(p.birthDate) : null;

  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <aside className="dialog sheet-panel patient-drawer" role="dialog" aria-modal="true" aria-labelledby="pd-name">
          <header>
            <div className="pd-title">
              {p && <span className="avatar patient-av" aria-hidden="true">{(p.firstName[0] + p.lastName[0]).toLocaleUpperCase('tr')}</span>}
              <div>
                <h2 id="pd-name">{p ? `${p.firstName} ${p.lastName}` : 'Yükleniyor…'}</h2>
                {p && (
                  <p className="muted">
                    {[years !== null && `${years} yaş`, p.visitState !== 'YOK' && PATIENT_VISIT_LABELS[p.visitState], p.kvkk ? 'KVKK onaylı' : 'KVKK onayı eksik'].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            </div>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>

          {error && <div className="alert" role="alert">{error}</div>}

          {p && (
            <>
              {p.alerts.length > 0 && (
                <section className="pd-alerts" aria-label="Kritik uyarılar">
                  <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
                  <ul>{p.alerts.map((a) => <li key={a}>{a}</li>)}</ul>
                </section>
              )}
              {(p.anamnesisDue || missing > 0 || p.noShowCount >= 2) && (
                <div className="pd-flags">
                  {p.anamnesisDue && <span className="badge tiny wait">Anamnez güncellenmeli</span>}
                  {missing > 0 && <span className="badge tiny wait">{missing} onam eksik</span>}
                  {p.noShowCount >= 2 && <span className="badge tiny warn">{p.noShowCount} kez gelmedi</span>}
                </div>
              )}

              {appointment && (
                <section className="pd-block">
                  <h3>Bugünkü randevu</h3>
                  <div className="pd-row">
                    <strong className="num">{hm(appointment.startsAt)}</strong>
                    <span>{appointment.procedure?.name ?? 'İşlem belirtilmedi'} · {appointment.doctor.name}{appointment.unit ? ` · ${appointment.unit.name}` : ''}</span>
                    <span className={`status st-${appointment.status}`}>{APPOINTMENT_STATUS_LABELS[appointment.status]}</span>
                  </div>
                  {appointment.note && <p className="muted small">{appointment.note}</p>}
                </section>
              )}

              <section className="pd-block">
                <h3>İletişim</h3>
                <a className="pd-phone" href={`tel:+90${p.phone}`}><Phone size={14} strokeWidth={1.5} />{phone(p.phone)}</a>
                {p.guardianName && <p className="muted small">Veli: {p.guardianName}{p.guardianPhone ? ` · ${phone(p.guardianPhone)}` : ''}</p>}
                {p.note && <p className="muted small">Not: {p.note}</p>}
              </section>

              {plans && (
                <section className="pd-block">
                  <h3>Tedavi planı</h3>
                  {activePlans.length ? (
                    activePlans.map((x) => (
                      <div key={x.id} className="pd-row">
                        <span>{x.title}</span>
                        <span className="muted small">{PLAN_STATUS_LABELS[x.status]}</span>
                        {can('fiyat:oku') && <span className="num">{formatTRY(x.totalKurus)}</span>}
                      </div>
                    ))
                  ) : (
                    <p className="muted small">Açık plan yok.</p>
                  )}
                </section>
              )}

              <section className="pd-block">
                <h3>Randevular</h3>
                {upcoming.map((a) => (
                  <div key={a.id} className="pd-row">
                    <span className="num">{shortDay(a.startsAt)} {hm(a.startsAt)}</span>
                    <span>{a.procedure?.name ?? '—'} · {a.doctor.name}</span>
                  </div>
                ))}
                {!upcoming.length && <p className="muted small">İleri tarihli randevu yok.</p>}
                {past.length > 0 && <p className="muted small">Son gelişler: {past.map((a) => `${shortDay(a.startsAt)} ${a.procedure?.name ?? ''}`.trim()).join(' · ')}</p>}
              </section>

              <footer className="row" style={{ justifyContent: 'flex-end' }}>
                <a className="btn primary" href={`#hastalar/${p.id}`} onClick={onClose}>Hasta kartını aç<ArrowRight size={16} strokeWidth={1.5} /></a>
              </footer>
            </>
          )}
        </aside>
      </div>
    </Portal>
  );
}
