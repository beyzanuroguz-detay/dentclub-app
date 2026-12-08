import {
  APPOINTMENT_STATUS_LABELS,
  isMinor,
  PATIENT_LANGUAGES,
  PATIENT_SOURCE_LABELS,
  PATIENT_VISIT_LABELS,
  type AnamnesisView,
  type PatientDetail,
  type PatientSummary,
} from '@dentclub/shared';
import { ArrowLeft, CalendarPlus, FileSignature, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { AlertTag, AnamnesisCard } from '../components/Anamnesis';
import { DentalTab } from '../components/Dental';
import { SessionsTab } from '../components/Sessions';
import { ConsentsTab } from '../components/Consents';
import { PlansTab } from '../components/Plans';
import { ImagesTab } from '../components/Images';
import { PrescriptionsTab } from '../components/Rx';
import { AccountTab } from '../components/Payments';
import { KvkkDialog } from '../components/KvkkDialog';
import { PatientForm } from '../components/PatientForm';
import { age, hm, phone, shortDay } from '../format';
import { useSession } from '../session';
import './patients.css';

const TABS = [
  { id: 'genel', label: 'Genel' },
  { id: 'sema', label: 'Muayene ve şema' },
  { id: 'goruntu', label: 'Görüntüler' },
  { id: 'plan', label: 'Tedavi planı' },
  { id: 'onam', label: 'Onamlar' },
  { id: 'seans', label: 'Seanslar' },
  { id: 'recete', label: 'Reçeteler' },
  { id: 'odeme', label: 'Ödemeler', perm: 'odeme:oku' },
] as const;

interface Props {
  id: string;
  version: number;
  toneOf(id: string): number | null;
  onAppointment(p: PatientSummary): void;
  onToast(msg: string): void;
  /** #hastalar/<id>/plan ile doğrudan plan sekmesi açılır. */
  initialTab?: string;
}

export function PatientCard({ id, version, onAppointment, onToast, initialTab }: Props) {
  const { can } = useSession();
  const [p, setP] = useState<PatientDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [consent, setConsent] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const [anam, setAnam] = useState<AnamnesisView | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>(TABS.find((t) => t.id === initialTab)?.id ?? 'genel');

  useEffect(() => {
    setP(null);
    setAnam(null);
    api.getPatient(id).then(setP, (e) => setError(e.message));
    api.anamnesis(id).then(setAnam, () => {});
  }, [id, version]);

  /** Anamnez kaydedilince uyarı bandı da güncellenir. */
  const onAnam = (v: AnamnesisView) => {
    setAnam(v);
    setP((x) => (x ? { ...x, alerts: v.current?.critical ?? [], anamnesisDue: v.due } : x));
  };

  if (error) {
    return (
      <section className="page">
        <a className="btn small back" href="#hastalar"><ArrowLeft size={14} strokeWidth={1.5} />Hastalar</a>
        <div className="alert" role="alert">{error}</div>
      </section>
    );
  }
  if (!p) return <section className="page"><p className="muted">Hasta kartı yükleniyor…</p></section>;

  const years = age(p.birthDate);
  const summary: PatientSummary = { id: p.id, firstName: p.firstName, lastName: p.lastName, phone: p.phone, nationalId: p.nationalId, noShowCount: p.noShowCount };
  const nowIso = new Date().toISOString();
  const upcoming = p.appointments.filter((a) => a.startsAt >= nowIso && a.status !== 'IPTAL').reverse();
  const past = p.appointments.filter((a) => a.startsAt < nowIso || a.status === 'IPTAL');

  const visitText = p.visitState === 'YOK' ? null : PATIENT_VISIT_LABELS[p.visitState];

  return (
    <section className="page patient-card">
      <a className="pc-back" href="#hastalar"><ArrowLeft size={15} strokeWidth={1.25} />Hastalar</a>

      <header className="pc-head">
        <span className="avatar patient-av xl" aria-hidden="true">{(p.firstName[0] + p.lastName[0]).toLocaleUpperCase('tr')}</span>
        <div className="pc-title">
          <div className="pc-name">
            <h1>{p.firstName} {p.lastName}</h1>
            <AlertTag patientId={p.id} alerts={p.alerts} view={anam} onView={onAnam} />
          </div>
          <div className="pc-meta">
            {years !== null && <span>{years} yaş</span>}
            <span>{phone(p.phone)}</span>
            {visitText && <span>{visitText}</span>}
            <span>{p.kvkk ? 'KVKK onaylı' : 'KVKK onayı eksik'}</span>
            {p.noShowCount >= 2 && <span className="warn-text">{p.noShowCount} kez gelmedi</span>}
          </div>
        </div>
        <div className="row pc-actions">
          {can('randevu:yaz') && <button className="btn primary" onClick={() => onAppointment(summary)}><CalendarPlus size={16} strokeWidth={1.25} />Randevu ver</button>}
          {can('hasta:yaz') && !p.kvkk && <button className="btn" onClick={() => setConsent(true)}><FileSignature size={16} strokeWidth={1.25} />KVKK onayı al</button>}
          {can('hasta:yaz') && <button className="btn" onClick={() => setEditing(true)}><Pencil size={16} strokeWidth={1.25} />Düzenle</button>}
        </div>
      </header>

      <div className="tabs" role="tablist" aria-label="Hasta kartı bölümleri">
        {TABS.filter((t) => (t.id !== 'recete' || can('recete:yaz')) && (t.id !== 'odeme' || can('odeme:oku'))).map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      {tab === 'sema' && <DentalTab patientId={p.id} minor={isMinor(p.birthDate)} />}
      {tab === 'goruntu' && <ImagesTab patientId={p.id} />}
      {tab === 'plan' && <PlansTab patientId={p.id} onToast={onToast} />}
      {tab === 'onam' && <ConsentsTab patient={p} onToast={onToast} />}
      {tab === 'odeme' && can('odeme:oku') && <AccountTab patientId={p.id} onToast={onToast} />}
      {tab === 'recete' && <PrescriptionsTab patientId={p.id} onToast={onToast} />}
      {tab === 'seans' && <SessionsTab patientId={p.id} onToast={onToast} onNextAppointment={() => onAppointment(summary)} />}

      {tab === 'genel' && (
        <div className="pc-cols">
          <div className="pc-main">
            <section className="glass card">
              <h2>Hasta bilgileri</h2>
              {p.note && <p className="pc-note"><span className="muted">Not · </span>{p.note}</p>}
              <dl className="info-grid">
                <Item k="TC kimlik no" v={p.nationalId} />
                {p.passportNo && <Item k="Pasaport no" v={p.passportNo} />}
                {p.nationality && <Item k="Uyruk" v={p.nationality} />}
                <Item k="Doğum tarihi" v={p.birthDate ? shortDay(`${p.birthDate}T12:00:00+03:00`) : null} />
                <Item k="İletişim dili" v={PATIENT_LANGUAGES[p.preferredLanguage] ?? p.preferredLanguage} />
                <Item k="Telefon" v={phone(p.phone)} />
                <Item k="E-posta" v={p.email} />
                <Item k="Adres" v={p.address} />
                {(p.guardianName || p.guardianPhone) && (
                  <Item k="Veli / vasi" v={`${p.guardianName ?? ''}${p.guardianPhone ? ` · ${phone(p.guardianPhone)}` : ''}`} />
                )}
                <Item k="Fatura" v={p.billingTitle ? `${p.billingTitle}${p.billingTaxNo ? ` · ${p.billingTaxNo}` : ''}` : 'Kendi adına'} />
                {p.billingAddress && <Item k="Fatura adresi" v={p.billingAddress} />}
                <Item k="Nereden duydu" v={`${PATIENT_SOURCE_LABELS[p.source]}${p.referredBy ? ` · ${p.referredBy}` : ''}`} />
                {can('kurum:oku') && <Item k="Anlaşmalı kurum" v={p.institution?.name ?? null} />}
                <Item k="Kayıt" v={shortDay(p.createdAt)} />
                <Item k="KVKK" v={p.kvkk ? `${shortDay(p.kvkk.at)} · ${p.kvkk.by ?? ''}` : null} empty="Alınmadı" />
                <Item k="Ticari ileti" v={p.marketingConsent ? 'İzin verdi' : 'İzin yok'} />
              </dl>
              {p.kvkk?.hasSignature && (signature ? (
                <img className="sig-img" src={signature} alt="Hastanın KVKK imzası" />
              ) : (
                <button className="text-link" onClick={() => api.kvkkSignature(p.id).then((r) => setSignature(r.signature))}>KVKK imzasını göster</button>
              ))}
            </section>

            <AnamnesisCard patientId={p.id} view={anam} onView={onAnam} />
          </div>

          <section className="glass card pc-side">
            <h2>Randevular</h2>
            {!p.appointments.length && <p className="muted">Henüz randevusu yok.</p>}
            <ApptList list={upcoming} title={upcoming.length ? 'Sıradaki' : null} />
            <ApptList list={past.slice(0, 8)} title={past.length ? 'Geçmiş' : null} />
          </section>
        </div>
      )}

      {editing && (
        <PatientForm
          initial={p}
          onClose={() => setEditing(false)}
          onSaved={(d) => {
            setEditing(false);
            setP(d);
            onToast('Hasta bilgileri güncellendi.');
          }}
        />
      )}
      {consent && (
        <KvkkDialog
          patient={p}
          onClose={() => setConsent(false)}
          onSaved={(d) => {
            setConsent(false);
            setP(d);
            onToast('KVKK onayı kaydedildi.');
          }}
        />
      )}
    </section>
  );
}

function Item({ k, v, empty = '—' }: { k: string; v: string | null; empty?: string }) {
  return (
    <div className="kv">
      <dt>{k}</dt>
      <dd className={v ? '' : 'muted'}>{v || empty}</dd>
    </div>
  );
}

const TONE: Record<string, string> = {
  PLANLANDI: 'var(--dot-plan)', ONAYLANDI: 'var(--ok)', GELDI: 'var(--wait)', ODADA: 'var(--wait)',
  TAMAMLANDI: 'var(--dot-diger)', GELMEDI: 'var(--bad)', IPTAL: 'var(--bad)',
};

function ApptList({ list, title }: { list: PatientDetail['appointments']; title: string | null }) {
  if (!list.length) return null;
  return (
    <div className="pc-appts-wrap">
      {title && <span className="label-caps">{title}</span>}
      <ul className="pc-appts">
        {list.map((a) => (
          <li key={a.id}>
            <i style={{ background: TONE[a.status] }} aria-hidden="true" />
            <span>
              <strong>{shortDay(a.startsAt)} · {hm(a.startsAt)}</strong>
              <small className="muted">{a.procedure?.name ?? 'Randevu'} · {a.doctor.name}</small>
            </span>
            <small className="muted">{APPOINTMENT_STATUS_LABELS[a.status]}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
