import {
  APPOINTMENT_STATUS_LABELS,
  isMinor,
  PATIENT_LANGUAGES,
  PATIENT_SOURCE_LABELS,
  type AnamnesisView,
  type PatientDetail,
  type PatientSummary,
} from '@dentclub/shared';
import { ArrowLeft, CalendarPlus, FileSignature, Pencil, ShieldAlert, ShieldCheck, StickyNote } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { api } from '../api';
import { AlertBand, AnamnesisCard } from '../components/Anamnesis';
import { DentalTab } from '../components/Dental';
import { ImagesTab } from '../components/Images';
import { Avatar } from '../components/Avatar';
import { KvkkDialog } from '../components/KvkkDialog';
import { PatientForm } from '../components/PatientForm';
import { age, hm, phone, shortDay } from '../format';
import { useSession } from '../session';
import { VisitBadge } from './Patients';
import './patients.css';

const TABS = [
  { id: 'genel', label: 'Genel' },
  { id: 'sema', label: 'Muayene ve şema' },
  { id: 'goruntu', label: 'Görüntüler' },
] as const;

interface Props {
  id: string;
  version: number;
  toneOf(id: string): number | null;
  onAppointment(p: PatientSummary): void;
  onToast(msg: string): void;
}

export function PatientCard({ id, version, toneOf, onAppointment, onToast }: Props) {
  const { can } = useSession();
  const [p, setP] = useState<PatientDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [consent, setConsent] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const [anam, setAnam] = useState<AnamnesisView | null>(null);
  const [tab, setTab] = useState<'genel' | 'sema' | 'goruntu'>('genel');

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

  return (
    <section className="page patient-card">
      <a className="btn small back" href="#hastalar"><ArrowLeft size={14} strokeWidth={1.5} />Hastalar</a>

      <AlertBand patientId={p.id} alerts={p.alerts} view={anam} onView={onAnam} />

      <header className="glass card pc-head">
        <span className="avatar patient-av xl" aria-hidden="true">{(p.firstName[0] + p.lastName[0]).toLocaleUpperCase('tr')}</span>
        <div className="pc-title">
          <h1>{p.firstName} {p.lastName}</h1>
          <div className="row">
            {years !== null && <span className="muted">{years} yaş</span>}
            <span className="muted">{phone(p.phone)}</span>
            {p.visitState !== 'YOK' && <VisitBadge state={p.visitState} />}
            {p.noShowCount >= 2 && <span className="badge warn">{p.noShowCount} kez gelmedi</span>}
            {p.kvkk ? (
              <span className="badge ok"><ShieldCheck size={14} strokeWidth={1.75} />KVKK onaylı</span>
            ) : (
              <span className="badge warn"><ShieldAlert size={14} strokeWidth={1.75} />KVKK onayı eksik</span>
            )}
          </div>
        </div>
        <div className="row pc-actions">
          {can('randevu:yaz') && <button className="btn primary" onClick={() => onAppointment(summary)}><CalendarPlus size={16} strokeWidth={1.5} />Randevu ver</button>}
          {can('hasta:yaz') && !p.kvkk && <button className="btn" onClick={() => setConsent(true)}><FileSignature size={16} strokeWidth={1.5} />KVKK onayı al</button>}
          {can('hasta:yaz') && <button className="btn" onClick={() => setEditing(true)}><Pencil size={16} strokeWidth={1.5} />Düzenle</button>}
        </div>
      </header>

      {p.note && (
        <div className="glass card pc-note" role="note">
          <StickyNote size={18} strokeWidth={1.5} aria-hidden="true" />
          <div><h3>Hasta notu</h3><p>{p.note}</p></div>
        </div>
      )}

      <div className="seg pc-tabs" role="tablist" aria-label="Hasta kartı bölümleri">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      {tab === 'sema' && <DentalTab patientId={p.id} minor={isMinor(p.birthDate)} />}
      {tab === 'goruntu' && <ImagesTab patientId={p.id} />}

      {tab === 'genel' && (<>
      <AnamnesisCard patientId={p.id} view={anam} onView={onAnam} />

      <div className="pc-grid stagger">
        <Info title="Kimlik">
          <Item k="TC kimlik no" v={p.nationalId} />
          {p.passportNo && <Item k="Pasaport no" v={p.passportNo} />}
          {p.nationality && <Item k="Uyruk" v={p.nationality} />}
          <Item k="Doğum tarihi" v={p.birthDate ? shortDay(`${p.birthDate}T12:00:00+03:00`) : null} />
          <Item k="İletişim dili" v={PATIENT_LANGUAGES[p.preferredLanguage] ?? p.preferredLanguage} />
        </Info>
        <Info title="İletişim">
          <Item k="Telefon" v={phone(p.phone)} />
          <Item k="E-posta" v={p.email} />
          <Item k="Adres" v={p.address} />
          {(p.guardianName || p.guardianPhone) && (
            <Item k="Veli / vasi" v={`${p.guardianName ?? ''}${p.guardianPhone ? ` · ${phone(p.guardianPhone)}` : ''}`} />
          )}
        </Info>
        <Info title="Fatura">
          <Item k="Unvan" v={p.billingTitle ?? (p.billingAddress || p.billingTaxNo ? null : `${p.firstName} ${p.lastName}`)} />
          <Item k="Vergi / TC no" v={p.billingTaxNo ?? p.nationalId} />
          <Item k="Fatura adresi" v={p.billingAddress ?? (p.address ? 'İletişim adresiyle aynı' : null)} />
        </Info>
        <Info title="Kayıt">
          <Item k="Nereden duydu" v={PATIENT_SOURCE_LABELS[p.source]} />
          {p.referredBy && <Item k="Tavsiye eden" v={p.referredBy} />}
          {can('kurum:oku') && <Item k="Anlaşmalı kurum" v={p.institution?.name ?? null} />}
          <Item k="Kayıt tarihi" v={shortDay(p.createdAt)} />
        </Info>
        <Info title="KVKK ve izinler">
          {p.kvkk ? (
            <>
              <Item k="Aydınlatma + açık rıza" v={`${shortDay(p.kvkk.at)} · ${p.kvkk.by ?? ''}`} />
              {p.kvkk.hasSignature && (
                <div className="kv">
                  <dt>İmza</dt>
                  <dd>
                    {signature ? (
                      <img className="sig-img" src={signature} alt="Hastanın KVKK imzası" />
                    ) : (
                      <button className="btn small" onClick={() => api.kvkkSignature(p.id).then((r) => setSignature(r.signature))}>İmzayı göster</button>
                    )}
                  </dd>
                </div>
              )}
            </>
          ) : (
            <Item k="Aydınlatma + açık rıza" v={null} empty="Alınmadı" />
          )}
          <Item k="Ticari ileti (SMS / e-posta)" v={p.marketingConsent ? 'İzin verdi' : 'İzin yok'} />
        </Info>
      </div>

      <div className="glass card">
        <div className="card-head">
          <div><h2>Randevular</h2><span className="muted">{p.appointments.length} kayıt</span></div>
        </div>
        {!p.appointments.length && <p className="muted">Henüz randevusu yok.</p>}
        {upcoming.length > 0 && <h3 className="pc-sub">Sıradaki</h3>}
        <ApptList list={upcoming} toneOf={toneOf} />
        {past.length > 0 && <h3 className="pc-sub">Geçmiş</h3>}
        <ApptList list={past} toneOf={toneOf} />
      </div>

      </>)}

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

function Info({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="glass card">
      <h3 className="pc-label">{title}</h3>
      <dl>{children}</dl>
    </div>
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

function ApptList({ list, toneOf }: { list: PatientDetail['appointments']; toneOf(id: string): number | null }) {
  if (!list.length) return null;
  return (
    <ul className="pc-appts">
      {list.map((a) => (
        <li key={a.id}>
          <span className="num pc-when"><strong>{shortDay(a.startsAt)}</strong><small className="muted">{hm(a.startsAt)}</small></span>
          <span className="who"><Avatar name={a.doctor.name} tone={toneOf(a.doctor.id)} size="sm" />{a.doctor.name}</span>
          <span>{a.procedure?.name ?? '—'}</span>
          <span className={`status st-${a.status}`}>{APPOINTMENT_STATUS_LABELS[a.status]}</span>
        </li>
      ))}
    </ul>
  );
}
