import { DateInput, Select } from './ui';
import { openPatient } from '../patientRoute';
import { Portal } from './Portal';
import {
  isMinor,
  PATIENT_LANGUAGES,
  PATIENT_SOURCE_LABELS,
  PATIENT_SOURCES,
  type InstitutionView,
  type PatientDetail,
  type PatientInput,
  type PatientSource,
  type PatientSummary,
} from '@dentclub/shared';
import { X } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { phone as fmtPhone } from '../format';
import { useSession } from '../session';

interface Props {
  /** Düzenlenecek kayıt; yoksa yeni hasta. */
  initial?: PatientDetail;
  onClose(): void;
  onSaved(p: PatientDetail): void;
}

type Form = Required<{ [K in keyof PatientInput]: NonNullable<PatientInput[K]> }>;

const fromDetail = (p?: PatientDetail): Form => ({
  firstName: p?.firstName ?? '',
  lastName: p?.lastName ?? '',
  nationalId: p?.nationalId ?? '',
  passportNo: p?.passportNo ?? '',
  nationality: p?.nationality ?? '',
  preferredLanguage: p?.preferredLanguage ?? 'tr',
  birthDate: p?.birthDate ?? '',
  phone: p ? fmtPhone(p.phone) : '',
  email: p?.email ?? '',
  address: p?.address ?? '',
  billingTitle: p?.billingTitle ?? '',
  billingTaxNo: p?.billingTaxNo ?? '',
  billingAddress: p?.billingAddress ?? '',
  guardianName: p?.guardianName ?? '',
  guardianPhone: p?.guardianPhone ? fmtPhone(p.guardianPhone) : '',
  institutionId: p?.institution?.id ?? '',
  source: p?.source ?? ('' as PatientSource),
  referredBy: p?.referredBy ?? '',
  note: p?.note ?? '',
});

export function PatientForm({ initial, onClose, onSaved }: Props) {
  const { can } = useSession();
  const [f, setF] = useState<Form>(() => fromDetail(initial));
  const [foreign, setForeign] = useState(!!initial?.passportNo && !initial.nationalId);
  const [billing, setBilling] = useState(!!(initial?.billingTitle || initial?.billingTaxNo || initial?.billingAddress));
  const [guardian, setGuardian] = useState(!!initial?.guardianName);
  const [institutions, setInstitutions] = useState<InstitutionView[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<PatientSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const minor = isMinor(f.birthDate || null);
  const showGuardian = guardian || minor;

  useEffect(() => {
    if (can('kurum:oku')) api.institutions().then((l) => setInstitutions(l.filter((k) => k.active || k.id === f.institutionId)), () => {});
  }, [can]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Form>(k: K) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    setExisting(null);
    const input: PatientInput = {
      ...f,
      nationalId: foreign ? null : f.nationalId,
      passportNo: foreign ? f.passportNo : null,
      nationality: foreign ? f.nationality : null,
      billingTitle: billing ? f.billingTitle : null,
      billingTaxNo: billing ? f.billingTaxNo : null,
      billingAddress: billing ? f.billingAddress : null,
      guardianName: showGuardian ? f.guardianName : null,
      guardianPhone: showGuardian ? f.guardianPhone : null,
      institutionId: can('kurum:oku') ? f.institutionId || null : undefined,
    };
    try {
      onSaved(initial ? await api.updatePatient(initial.id, input) : await api.createPatient(input));
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(Object.fromEntries(err.fields.map((x) => [x.field === 'nationalId' && foreign ? 'passportNo' : x.field, x.message])));
        setError(err.message);
        if (err.existing) setExisting(err.existing);
      } else setError('Kaydedilemedi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog wide" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="pf-title" noValidate>
          <header>
            <h2 id="pf-title">{initial ? 'Hasta bilgilerini düzenle' : 'Yeni hasta kaydı'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>

          {error && (
            <div className="alert" role="alert">
              <span>{error}</span>
              {existing && <button type="button" className="btn small" onClick={() => { onClose(); openPatient(existing.id); }}>{existing.firstName} {existing.lastName} kartını aç</button>}
            </div>
          )}

          <fieldset className="na-section">
            <legend>Kimlik</legend>
            <div className="seg" role="group" aria-label="Uyruk">
              <button type="button" aria-pressed={!foreign} onClick={() => setForeign(false)}>T.C. vatandaşı</button>
              <button type="button" aria-pressed={foreign} onClick={() => setForeign(true)}>Yabancı uyruklu</button>
            </div>
            <div className="grid2">
              <F id="pf-fn" label="Ad" err={errors.firstName}><input id="pf-fn" value={f.firstName} onChange={set('firstName')} autoComplete="off" /></F>
              <F id="pf-ln" label="Soyad" err={errors.lastName}><input id="pf-ln" value={f.lastName} onChange={set('lastName')} autoComplete="off" /></F>
              {foreign ? (
                <>
                  <F id="pf-pp" label="Pasaport no" err={errors.passportNo}><input id="pf-pp" value={f.passportNo} onChange={set('passportNo')} /></F>
                  <F id="pf-nat" label="Uyruk" err={errors.nationality}><input id="pf-nat" value={f.nationality} onChange={set('nationality')} placeholder="Örn. Almanya" /></F>
                </>
              ) : (
                <F id="pf-tc" label="TC kimlik no" err={errors.nationalId}>
                  <input id="pf-tc" value={f.nationalId} onChange={set('nationalId')} inputMode="numeric" maxLength={11} />
                </F>
              )}
              <F id="pf-bd" label="Doğum tarihi" err={errors.birthDate}><DateInput id="pf-bd" value={f.birthDate} onChange={set('birthDate')} max={new Date().toISOString().slice(0, 10)} /></F>
              <F id="pf-lang" label="İletişim dili" err={errors.preferredLanguage}>
                <Select id="pf-lang" value={f.preferredLanguage} onChange={set('preferredLanguage')}>
                  {Object.entries(PATIENT_LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </F>
            </div>
          </fieldset>

          <fieldset className="na-section">
            <legend>İletişim</legend>
            <div className="grid2">
              <F id="pf-ph" label="Telefon" err={errors.phone}><input id="pf-ph" value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="5XX XXX XX XX" /></F>
              <F id="pf-em" label="E-posta (isteğe bağlı)" err={errors.email}><input id="pf-em" type="email" value={f.email} onChange={set('email')} /></F>
              <div style={{ gridColumn: '1 / -1' }}>
                <F id="pf-ad" label="Adres" err={errors.address}><textarea id="pf-ad" value={f.address} onChange={set('address')} rows={2} /></F>
              </div>
            </div>
            {!minor && (
              <label className="check inline">
                <input type="checkbox" checked={guardian} onChange={(e) => setGuardian(e.target.checked)} />
                <span>Veli / vasi bilgisi ekle</span>
              </label>
            )}
            {showGuardian && (
              <div className="grid2">
                {minor && <p className="muted" style={{ gridColumn: '1 / -1', margin: 0 }}>Hasta 18 yaşından küçük: veli bilgisi zorunlu.</p>}
                <F id="pf-gn" label="Veli adı soyadı" err={errors.guardianName}><input id="pf-gn" value={f.guardianName} onChange={set('guardianName')} /></F>
                <F id="pf-gp" label="Veli telefonu" err={errors.guardianPhone}><input id="pf-gp" value={f.guardianPhone} onChange={set('guardianPhone')} inputMode="tel" /></F>
              </div>
            )}
          </fieldset>

          <fieldset className="na-section">
            <legend>Fatura</legend>
            <label className="check inline">
              <input type="checkbox" checked={billing} onChange={(e) => setBilling(e.target.checked)} />
              <span>Fatura başka bir kişi ya da şirket adına kesilecek</span>
            </label>
            {billing && (
              <div className="grid2">
                <F id="pf-bt" label="Unvan / ad soyad" err={errors.billingTitle}><input id="pf-bt" value={f.billingTitle} onChange={set('billingTitle')} /></F>
                <F id="pf-tx" label="Vergi no / TC" err={errors.billingTaxNo}><input id="pf-tx" value={f.billingTaxNo} onChange={set('billingTaxNo')} inputMode="numeric" maxLength={11} /></F>
                <div style={{ gridColumn: '1 / -1' }}>
                  <F id="pf-ba" label="Fatura adresi" err={errors.billingAddress}><textarea id="pf-ba" value={f.billingAddress} onChange={set('billingAddress')} rows={2} /></F>
                </div>
              </div>
            )}
          </fieldset>

          <fieldset className="na-section">
            <legend>Kayıt</legend>
            <div className="grid2">
              <F id="pf-src" label="Kliniği nereden duydu" err={errors.source}>
                <Select id="pf-src" value={f.source} onChange={set('source')}>
                  <option value="" disabled>Seçin</option>
                  {PATIENT_SOURCES.map((s) => <option key={s} value={s}>{PATIENT_SOURCE_LABELS[s]}</option>)}
                </Select>
              </F>
              {f.source === 'TAVSIYE' ? (
                <F id="pf-ref" label="Tavsiye eden" err={errors.referredBy}><input id="pf-ref" value={f.referredBy} onChange={set('referredBy')} /></F>
              ) : (
                <span />
              )}
              {can('kurum:oku') && (
                <F id="pf-inst" label="Anlaşmalı kurum (yalnız yönetici görür)" err={errors.institutionId}>
                  <Select id="pf-inst" value={f.institutionId} onChange={set('institutionId')}>
                    <option value="">Yok</option>
                    {institutions.map((k) => <option key={k.id} value={k.id}>{k.name}{k.active ? '' : ' (pasif)'}</option>)}
                  </Select>
                </F>
              )}
              <div style={{ gridColumn: '1 / -1' }}>
                <F id="pf-note" label="Hasta notu (kartın üstünde görünür)" err={errors.note}><textarea id="pf-note" value={f.note} onChange={set('note')} rows={2} /></F>
              </div>
            </div>
          </fieldset>

          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : initial ? 'Değişiklikleri kaydet' : 'Hastayı kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}

function F({ id, label, err, children }: { id: string; label: string; err?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {err && <span className="err">{err}</span>}
    </div>
  );
}
