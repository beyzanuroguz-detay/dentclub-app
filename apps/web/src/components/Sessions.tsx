import { DateInput, Select } from './ui';
import {
  type StockLotOption,
  isDoctorRole,
  SESSION_STATUS_LABELS,
  type MetaView,
  type PatientProgress,
  type PlanProgressItem,
  type SessionView,
} from '@dentclub/shared';
import { AlertTriangle, CalendarPlus, Check, Clock, ScanBarcode, Stethoscope, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { clinicDate, shortDay } from '../format';
import { useSession } from '../session';
import { Portal } from './Portal';
import './sessions.css';

const errText = (e: unknown) => (e instanceof ApiError ? e.fields[0]?.message ?? e.message : 'İşlem tamamlanamadı.');

/** Hasta kartı > Seanslar: plan ilerlemesi, seans geçmişi, seans girişi ve hekim onayı. */
export function SessionsTab({ patientId, onToast, onNextAppointment }: { patientId: string; onToast(t: string): void; onNextAppointment(): void }) {
  const { can, user } = useSession();
  const [progress, setProgress] = useState<PatientProgress | null>(null);
  const [list, setList] = useState<SessionView[] | null>(null);
  const [meta, setMeta] = useState<MetaView | null>(null);
  const [entering, setEntering] = useState(false);
  const [approving, setApproving] = useState<SessionView | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api.progress(patientId).then(setProgress, (e) => setError(e.message));
    api.sessions(patientId).then(setList, (e) => setError(e.message));
  };
  useEffect(() => {
    load();
    api.meta().then(setMeta, () => {});
  }, [patientId]);

  const open = progress?.items.filter((i) => !i.completed) ?? [];
  const plans = [...new Set(progress?.items.map((i) => i.planId))];

  return (
    <div className="sessions">
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="card-head">
        <div>
          <h2>Seanslar</h2>
          <span className="muted">Plandaki işlemler seans seans işaretlenir. Asistan girer, hekim onaylar; yalnız onaylı seanslar ilerlemeye sayılır.</span>
        </div>
        {can('seans:yaz') && open.length > 0 && <button className="btn primary small" onClick={() => setEntering(true)}><Stethoscope size={14} strokeWidth={1.5} />Seans gir</button>}
      </div>

      {progress?.delay && (
        <div className="note-line warn-note" role="status">
          <AlertTriangle size={15} strokeWidth={1.5} aria-hidden="true" />
          {progress.delay.planTitle}: {progress.delay.stage}. aşama {progress.delay.days} gündür bekliyor ve ileri randevu yok.
          {can('randevu:yaz') && <button className="link" onClick={onNextAppointment}>Randevu ver</button>}
        </div>
      )}
      {justSaved && can('randevu:yaz') && (
        <div className="note-line next-appt">
          Seans kaydedildi. Hasta koltuktayken sonraki randevuyu verin.
          <button className="btn small primary" onClick={() => { setJustSaved(false); onNextAppointment(); }}><CalendarPlus size={14} strokeWidth={1.5} />Sonraki randevu</button>
        </div>
      )}

      {progress && !progress.items.length && <div className="glass card"><p className="muted">Onaylı tedavi planı yok. Seans girmek için önce Tedavi planı sekmesinde planı onaylatın.</p></div>}

      {plans.map((pid) => {
        const its = progress!.items.filter((i) => i.planId === pid);
        const doneCount = its.filter((i) => i.completed).length;
        return (
          <section key={pid} className="glass card progress-card">
            <div className="card-head">
              <h3>{its[0].planTitle}</h3>
              <span className="muted">{doneCount}/{its.length} işlem tamamlandı</span>
            </div>
            <div className="bar" aria-hidden="true"><i style={{ width: `${(doneCount / its.length) * 100}%` }} /></div>
            <ol className="stages">
              {[...new Set(its.map((i) => i.stage))].map((st) => (
                <li key={st}>
                  <span className="muted small">{st}. aşama</span>
                  {its.filter((i) => i.stage === st).map((i) => <ProgressRow key={i.planItemId} i={i} />)}
                </li>
              ))}
            </ol>
          </section>
        );
      })}

      {list && list.length > 0 && <h3 className="sub-h">Seans geçmişi</h3>}
      <ul className="session-list">
        {list?.map((s) => (
          <li key={s.id} className="glass">
            <div className="s-head">
              <strong className="num">{shortDay(s.date)}</strong>
              <span>{s.doctor.name}{s.durationMin ? ` · ${s.durationMin} dk` : ''}</span>
              <span className={`badge tiny ${s.status === 'ONAYLANDI' ? 'ok' : 'wait'}`}>{SESSION_STATUS_LABELS[s.status]}</span>
              {s.status === 'BEKLIYOR' && can('seans:onayla') && <button className="btn small primary" onClick={() => setApproving(s)}><Check size={14} strokeWidth={1.5} />Onayla</button>}
            </div>
            <ul className="s-items">
              {s.items.map((i) => (
                <li key={i.id}>
                  <span className="tooth-no">{i.tooth ?? '—'}</span>
                  <span>
                    {i.name}{i.completed && <span className="badge tiny ok">tamamlandı</span>}
                    {(i.material || i.lot) && <small className="muted block">{[i.material, i.lot && `Lot/seri: ${i.lot}`].filter(Boolean).join(' · ')}</small>}
                    {i.note && <small className="muted block">{i.note}</small>}
                  </span>
                </li>
              ))}
            </ul>
            {s.note && <p className="muted small">{s.note}</p>}
            <small className="muted">Giren: {s.enteredBy}{s.approvedBy ? ` · Onaylayan: ${s.approvedBy}` : ''}</small>
            {s.satisfactionNote && <p className="sat-note"><span className="muted small">Memnuniyet notu (yalnız hekimler görür):</span> {s.satisfactionNote}</p>}
          </li>
        ))}
      </ul>

      {entering && meta && progress && (
        <SessionDialog
          patientId={patientId}
          items={open}
          doctors={meta.doctors}
          defaultDoctor={user && isDoctorRole(user.role) ? user.id : meta.doctors[0]?.id ?? ''}
          onClose={() => setEntering(false)}
          onSaved={(s) => {
            setEntering(false);
            setJustSaved(true);
            onToast(s.status === 'ONAYLANDI' ? 'Seans kaydedildi ve onaylandı.' : 'Seans kaydedildi; hekim onayı bekliyor.');
            load();
          }}
        />
      )}
      {approving && (
        <ApproveSession
          s={approving}
          onClose={() => setApproving(null)}
          onDone={() => {
            setApproving(null);
            onToast('Seans onaylandı.');
            load();
          }}
        />
      )}
    </div>
  );
}

function ProgressRow({ i }: { i: PlanProgressItem }) {
  return (
    <div className={`p-row ${i.completed ? 'done' : ''}`}>
      <span className="tooth-no">{i.tooth ?? '—'}</span>
      <span>{i.name}</span>
      <span className="muted small num">{i.completed ? <><Check size={13} strokeWidth={2} /> Tamamlandı</> : `${i.sessionsDone}/${i.sessionsPlanned} seans`}</span>
      <span className="muted small">{i.lastAt ? shortDay(i.lastAt) : ''}</span>
    </div>
  );
}

interface Row { planItemId: string; on: boolean; completed: boolean; material: string; lot: string; stockLotId: string; note: string }

function SessionDialog({ patientId, items, doctors, defaultDoctor, onClose, onSaved }: { patientId: string; items: PlanProgressItem[]; doctors: MetaView['doctors']; defaultDoctor: string; onClose(): void; onSaved(s: SessionView): void }) {
  const { can } = useSession();
  const doctor = can('seans:onayla');
  const [date, setDate] = useState(clinicDate());
  const [doctorId, setDoctorId] = useState(defaultDoctor);
  const [duration, setDuration] = useState('');
  const [note, setNote] = useState('');
  const [sat, setSat] = useState('');
  const [approve, setApprove] = useState(doctor);
  const [rows, setRows] = useState<Row[]>(items.map((i) => ({ planItemId: i.planItemId, on: false, completed: i.sessionsDone + 1 >= i.sessionsPlanned, material: '', lot: '', stockLotId: '', note: '' })));
  const [lots, setLots] = useState<StockLotOption[]>([]);
  useEffect(() => {
    if (can('stok:yaz')) api.stockLots().then(setLots, () => {});
  }, [can]);
  const [consentWarn, setConsentWarn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (id: string, v: Partial<Row>) => setRows((rs) => rs.map((r) => (r.planItemId === id ? { ...r, ...v } : r)));
  const minStage = Math.min(...items.map((i) => i.stage));

  async function submit(e: FormEvent, ack = false) {
    e.preventDefault();
    setError(null);
    const chosen = rows.filter((r) => r.on);
    if (!chosen.length) return setError('Bu seansta yapılan en az bir işlemi işaretleyin.');
    setBusy(true);
    try {
      onSaved(
        await api.createSession(patientId, {
          doctorId, date, durationMin: duration ? Number(duration) : null, note: note || null, ackMissingConsent: ack, approve,
          satisfactionNote: doctor ? sat || null : undefined,
          items: chosen.map((r) => ({ planItemId: r.planItemId, completed: r.completed, material: r.material || null, lot: r.lot || null, stockLotId: r.stockLotId || null, note: r.note || null })),
        }),
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.message.startsWith('Onam eksik')) setConsentWarn(err.message);
      else setError(errText(err));
      setBusy(false);
    }
  }

  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog sheet-panel" onSubmit={(e) => submit(e)} role="dialog" aria-modal="true" aria-labelledby="ss-title">
          <header>
            <h2 id="ss-title">Seans gir</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          {consentWarn && (
            <div className="note-line warn-note consent-gate" role="alertdialog">
              <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{consentWarn}</span>
              <div className="row">
                <button type="button" className="btn small" onClick={() => setConsentWarn(null)}>Vazgeç</button>
                <button type="button" className="btn small primary" disabled={busy} onClick={(e) => submit(e as unknown as FormEvent, true)}>Uyarıyı gördüm, kaydet</button>
              </div>
            </div>
          )}
          <div className="grid3">
            <div className="field"><label htmlFor="ss-d">Tarih</label><DateInput id="ss-d" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="field">
              <label htmlFor="ss-doc">Hekim</label>
              <Select id="ss-doc" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
            </div>
            <div className="field"><label htmlFor="ss-dur"><Clock size={12} strokeWidth={1.5} /> Süre (dk)</label><input id="ss-dur" type="number" min={1} max={600} value={duration} onChange={(e) => setDuration(e.target.value)} /></div>
          </div>

          <fieldset className="field">
            <legend>Bu seansta yapılanlar (onaylı plandan)</legend>
            <div className="s-pick">
              {items.map((i) => {
                const r = rows.find((x) => x.planItemId === i.planItemId)!;
                return (
                  <div key={i.planItemId} className={`s-pick-row ${r.on ? 'on' : ''}`}>
                    <label className="check inline">
                      <input type="checkbox" checked={r.on} onChange={(e) => patch(i.planItemId, { on: e.target.checked })} />
                      <span><strong>{i.tooth ? `${i.tooth} · ` : ''}{i.name}</strong> <small className="muted">{i.stage}. aşama · {i.sessionsDone}/{i.sessionsPlanned} seans{i.stage > minStage ? ' · önceki aşama bitmedi' : ''}</small></span>
                    </label>
                    {r.on && (
                      <div className="s-pick-detail">
                        <label className="check inline"><input type="checkbox" checked={r.completed} onChange={(e) => patch(i.planItemId, { completed: e.target.checked })} /><span>Bu işlem bu seansla tamamlandı</span></label>
                        <div className="grid2 tight">
                          <div className="field"><label htmlFor={`m-${i.planItemId}`}>Malzeme / marka</label><input id={`m-${i.planItemId}`} value={r.material} onChange={(e) => patch(i.planItemId, { material: e.target.value })} /></div>
                          <div className="field">
                            <label htmlFor={`l-${i.planItemId}`}><ScanBarcode size={12} strokeWidth={1.5} /> Seri / lot (barkod okutun)</label>
                            <input id={`l-${i.planItemId}`} value={r.lot} onChange={(e) => patch(i.planItemId, { lot: e.target.value, stockLotId: '' })} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} placeholder="İmplant ve malzemede zorunlu tutun" />
                          </div>
                        </div>
                        {lots.length > 0 && (
                          <div className="field">
                            <label htmlFor={`st-${i.planItemId}`}>Stoktan düş (okutulan seri/lot stokta varsa kendiliğinden düşer)</label>
                            <Select
                              id={`st-${i.planItemId}`}
                              value={r.stockLotId}
                              onChange={(e) => {
                                const l = lots.find((x) => x.id === e.target.value);
                                patch(i.planItemId, l ? { stockLotId: l.id, material: [l.itemName, l.brand].filter(Boolean).join(' · '), lot: l.serialNo ?? l.lotNo ?? '' } : { stockLotId: '' });
                              }}
                            >
                              <option value="">Seçilmedi</option>
                              {lots.map((l) => <option key={l.id} value={l.id}>{l.itemName} · {[l.serialNo, l.lotNo].filter(Boolean).join(' / ')} · {l.qty} adet{l.expiryDate ? ` · SKT ${l.expiryDate.split('-').reverse().join('.')}` : ''}</option>)}
                            </Select>
                          </div>
                        )}
                        <div className="field"><label htmlFor={`n-${i.planItemId}`}>Not</label><input id={`n-${i.planItemId}`} value={r.note} onChange={(e) => patch(i.planItemId, { note: e.target.value })} /></div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <small className="muted">Plan dışı bir işlem yapıldıysa önce Tedavi planı sekmesinden planı revize edin.</small>
          </fieldset>

          <div className="field"><label htmlFor="ss-note">Seans notu</label><textarea id="ss-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          {doctor && (
            <>
              <div className="field"><label htmlFor="ss-sat">Memnuniyet notu (yalnız hekimler görür)</label><input id="ss-sat" value={sat} onChange={(e) => setSat(e.target.value)} /></div>
              <label className="check inline"><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} /><span>Hekim olarak onaylıyorum</span></label>
            </>
          )}
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Seansı kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}

function ApproveSession({ s, onClose, onDone }: { s: SessionView; onClose(): void; onDone(): void }) {
  const [sat, setSat] = useState(s.satisfactionNote ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.approveSession(s.id, sat || null);
      onDone();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  }
  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog narrow" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="sa-title">
          <header>
            <h2 id="sa-title">Seansı onayla</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          <p className="muted">{shortDay(s.date)} · {s.items.map((i) => `${i.tooth ?? ''} ${i.name}`.trim()).join(', ')} · Giren: {s.enteredBy}</p>
          <div className="field"><label htmlFor="sa-sat">Memnuniyet notu (yalnız hekimler görür)</label><input id="sa-sat" value={sat} onChange={(e) => setSat(e.target.value)} /></div>
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Onayla'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}
