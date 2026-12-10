import { freeSlots, inShift } from '../pages/calendarLayout';
import { Confirm } from './Confirm';
import { isOffShiftError } from './MoveConfirm';
import { DateInput, Select, TimeInput } from './ui';
import { Portal } from './Portal';
import {
  PATIENT_SOURCE_LABELS,
  INACTIVE_STATUSES,
  PATIENT_SOURCES,
  type AppointmentView,
  type MetaView,
  type PatientSource,
  type PatientSummary,
} from '@dentclub/shared';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { api, ApiError, type QuickPatient } from '../api';
import { at, phone, weekday } from '../format';

interface Props {
  meta: MetaView;
  initial: { date: string; doctorId?: string; time?: string; patient?: PatientSummary };
  onClose(): void;
  onCreated(a: AppointmentView): void;
}

const emptyPatient: QuickPatient = { firstName: '', lastName: '', phone: '', nationalId: '', source: '' as PatientSource, referredBy: '' };

export function NewAppointmentDialog({ meta, initial, onClose, onCreated }: Props) {
  const [patient, setPatient] = useState<PatientSummary | null>(initial.patient ?? null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PatientSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [np, setNp] = useState<QuickPatient>(emptyPatient);
  const [existing, setExisting] = useState<PatientSummary | null>(null);

  const working = meta.doctors.filter((d) => d.shifts.some((s) => s.weekday === weekday(initial.date)));
  const [doctorId, setDoctorId] = useState(initial.doctorId ?? working[0]?.id ?? meta.doctors[0]?.id ?? '');
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time ?? '10:00');
  const [procedureTypeId, setProcedureTypeId] = useState('');
  const [duration, setDuration] = useState(60);
  const [unitId, setUnitId] = useState('');
  const [isEmergency, setIsEmergency] = useState(false);
  const [note, setNote] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [askOffShift, setAskOffShift] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => searchRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (patient || creating || q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => api.searchPatients(q).then(setResults, () => setResults([])), 200);
    return () => clearTimeout(t);
  }, [q, patient, creating]);

  const proc = useMemo(() => meta.procedureTypes.find((p) => p.id === procedureTypeId), [meta, procedureTypeId]);
  useEffect(() => {
    if (proc) setDuration(proc.defaultDurationMin);
  }, [proc]);

  // Uyarı yalnız bilgi verir; kayda burada engel konmaz (kural sunucudadır).
  const chosen = meta.doctors.find((d) => d.id === doctorId);
  const offHours = !!chosen && !!date && !!time && !inShift(chosen.shifts, date, time, duration);
  // Hekimin (ve seçiliyse ünitin) o günkü boş saatleri
  const [dayList, setDayList] = useState<AppointmentView[]>([]);
  useEffect(() => {
    if (!date) return;
    let live = true;
    api.listDay(date).then((l) => live && setDayList(l), () => live && setDayList([]));
    return () => { live = false; };
  }, [date]);
  const free = useMemo(() => {
    if (!chosen || !date || duration < 5) return [];
    const busy = dayList.filter((a) => !INACTIVE_STATUSES.includes(a.status) && (a.doctor.id === doctorId || (!!unitId && a.unit?.id === unitId)));
    return freeSlots(chosen.shifts, date, duration, busy);
  }, [chosen, date, duration, dayList, doctorId, unitId]);

  async function savePatient(): Promise<PatientSummary | null> {
    try {
      const p = await api.quickPatient({ ...np, nationalId: np.nationalId || undefined, referredBy: np.referredBy || undefined });
      setPatient(p);
      setCreating(false);
      return p;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.existing) {
        setExisting(e.existing);
      } else if (e instanceof ApiError) {
        setFields(Object.fromEntries(e.fields.map((f) => [f.field, f.message])));
        setError(e.message);
      }
      return null;
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (offHours && (patient || creating)) return setAskOffShift(true);
    void save(false);
  }

  async function save(offShiftConfirmed: boolean) {
    setAskOffShift(false);
    setError(null);
    setFields({});
    setBusy(true);
    try {
      let p = patient;
      if (!p && creating) p = await savePatient();
      if (!p) {
        if (!creating) setError('Önce hastayı seçin ya da yeni hasta ekleyin.');
        return;
      }
      const a = await api.createAppointment({
        patientId: p.id,
        doctorId,
        unitId: unitId || null,
        procedureTypeId: procedureTypeId || null,
        startsAt: at(date, time),
        durationMin: duration,
        isEmergency,
        note: note || undefined,
        offShiftConfirmed,
      });
      onCreated(a);
    } catch (err) {
      if (!offShiftConfirmed && isOffShiftError(err)) setAskOffShift(true);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof QuickPatient) => (e: { target: { value: string } }) => setNp({ ...np, [k]: e.target.value });

  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="na-title">
          <header>
            <h2 id="na-title">Yeni randevu</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>

          {error && <div className="alert" role="alert">{error}</div>}

          <fieldset className="na-section">
            <legend>Hasta</legend>
            {patient ? (
              <div className="picked">
                <div>
                  <strong>{patient.firstName} {patient.lastName}</strong>
                  <small>{phone(patient.phone)}</small>
                  {patient.noShowCount >= 2 && <span className="badge warn">{patient.noShowCount} kez gelmedi</span>}
                </div>
                <button type="button" className="btn small" onClick={() => { setPatient(null); setQ(''); }}>Değiştir</button>
              </div>
            ) : !creating ? (
              <>
                <div className="field">
                  <label htmlFor="na-q">Ad, soyad, telefon ya da TC ile ara</label>
                  <input id="na-q" ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" placeholder="Ör. Ayşe Yılmaz ya da 532…" />
                </div>
                {results.length > 0 && (
                  <ul className="results">
                    {results.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => setPatient(r)}>
                          <strong>{r.firstName} {r.lastName}</strong>
                          <small>{phone(r.phone)}</small>
                          {r.noShowCount >= 2 && <span className="badge warn">{r.noShowCount} kez gelmedi</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {q.trim().length >= 2 && !results.length && <p className="muted">Kayıtlı hasta bulunamadı.</p>}
                <button type="button" className="btn small" onClick={() => { setCreating(true); const [f, ...l] = q.trim().split(/\s+/); if (!/\d/.test(q)) setNp({ ...emptyPatient, firstName: f ?? '', lastName: l.join(' ') }); }}>
                  <Plus size={14} strokeWidth={1.5} />Yeni hasta ekle
                </button>
              </>
            ) : (
              <div className="grid2">
                {existing && (
                  <div className="alert exists" style={{ gridColumn: '1 / -1' }}>
                    Bu hasta zaten kayıtlı: {existing.firstName} {existing.lastName}, {phone(existing.phone)}.
                    <button type="button" className="btn small" onClick={() => { setPatient(existing); setCreating(false); setExisting(null); }}>Bu hastayı seç</button>
                  </div>
                )}
                <Field id="np-first" label="Ad" err={fields.firstName}><input id="np-first" value={np.firstName} onChange={set('firstName')} required /></Field>
                <Field id="np-last" label="Soyad" err={fields.lastName}><input id="np-last" value={np.lastName} onChange={set('lastName')} required /></Field>
                <Field id="np-phone" label="Telefon" err={fields.phone}><input id="np-phone" type="tel" inputMode="tel" value={np.phone} onChange={set('phone')} placeholder="5XX XXX XX XX" required /></Field>
                <Field id="np-tc" label="TC kimlik no (isteğe bağlı)" err={fields.nationalId}><input id="np-tc" inputMode="numeric" maxLength={11} value={np.nationalId} onChange={set('nationalId')} /></Field>
                <Field id="np-src" label="Kliniği nereden duydu?" err={fields.source}>
                  <Select id="np-src" value={np.source} onChange={set('source')} required>
                    <option value="" disabled>Seçin</option>
                    {PATIENT_SOURCES.map((s) => <option key={s} value={s}>{PATIENT_SOURCE_LABELS[s]}</option>)}
                  </Select>
                </Field>
                {np.source === 'TAVSIYE' && (
                  <Field id="np-ref" label="Kim önerdi?"><input id="np-ref" value={np.referredBy} onChange={set('referredBy')} /></Field>
                )}
                <button type="button" className="btn small" style={{ justifySelf: 'start', alignSelf: 'end' }} onClick={() => { setCreating(false); setExisting(null); setFields({}); }}><Search size={14} strokeWidth={1.5} />Kayıtlı hastalarda ara</button>
              </div>
            )}
          </fieldset>

          <fieldset className="na-section">
            <legend>Randevu</legend>
            <div className="grid2">
              <Field id="na-doc" label="Hekim">
                <Select id="na-doc" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                  {meta.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.role === 'GECE_HEKIMI' ? ' (gece)' : ''}</option>)}
                </Select>
              </Field>
              <Field id="na-proc" label="İşlem">
                <Select id="na-proc" value={procedureTypeId} onChange={(e) => setProcedureTypeId(e.target.value)}>
                  <option value="">Seçin</option>
                  {meta.procedureTypes.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.defaultDurationMin} dk</option>)}
                </Select>
              </Field>
              <Field id="na-date" label="Tarih"><DateInput id="na-date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
              <div className="grid2 tight">
                <Field id="na-time" label="Saat"><TimeInput id="na-time" step={900} value={time} onChange={(e) => setTime(e.target.value)} required /></Field>
                <Field id="na-dur" label="Süre (dk)"><input id="na-dur" type="number" min={5} max={480} step={5} value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></Field>
              </div>
              <div className="field">
                <span className="label-caps">Boş saatler{chosen ? ` · ${chosen.name}` : ''}</span>
                {free.length ? (
                  <div className="slot-chips" role="group" aria-label="Boş saatler">
                    {free.map((t) => <button type="button" key={t} className="seg-chip" aria-pressed={t === time} onClick={() => setTime(t)}>{t}</button>)}
                  </div>
                ) : <small className="muted">Bu gün vardiya içinde boş saat yok; başka gün ya da hekim seçin.</small>}
              </div>
              <Field id="na-unit" label="Ünit">
                <Select id="na-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                  <option value="">Sonra belirlenecek</option>
                  {meta.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </Select>
              </Field>
              <label className="check">
                <input type="checkbox" checked={isEmergency} onChange={(e) => setIsEmergency(e.target.checked)} />
                <span><strong>Acil hasta</strong><small>Mesai dışına da alınabilir. Dolu saate randevu verilmez.</small></span>
              </label>
            </div>
            {offHours && (
              <div className="alert" role="status">
                Bu saat {chosen!.name} için mesai dışı. Kaydederken onayınız istenir.
              </div>
            )}
            <Field id="na-note" label="Not (isteğe bağlı)"><textarea id="na-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </fieldset>

          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Randevuyu kaydet'}</button>
          </footer>
        </form>
      </div>
      {askOffShift && (
        <Confirm title="Mesai dışı randevu kaydedilsin mi?" confirmLabel="Mesai dışı kaydet" onConfirm={() => void save(true)} onClose={() => setAskOffShift(false)}>
          <p>Bu saat {chosen?.name} için mesai dışı. Onayınız adınızla erişim loguna yazılır.</p>
        </Confirm>
      )}
    </Portal>
  );
}

function Field({ id, label, err, children }: { id: string; label: string; err?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {err && <span className="err">{err}</span>}
    </div>
  );
}
