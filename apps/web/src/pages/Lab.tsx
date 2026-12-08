import { useDataVersion } from '../patientRoute';
import { DateInput, Select } from '../components/ui';
import { Fragment } from 'react';
import { PatientName } from '../components/PatientName';
import {
  formatTRY, LAB_STATUS_LABELS, LAB_TRANSITIONS, LAB_FITTING_BUFFER_DAYS, parseTlToKurus,
  type LabOrderView, type LabStatus, type LabView, type MetaView, type PatientSummary, type PlanProgressItem,
} from '@dentclub/shared';
import { AlertTriangle, CalendarPlus, FlaskConical, Plus, Printer, Settings2, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { ApiError } from '../api/types';
import { Portal } from '../components/Portal';
import { addDays, clinicDate, phone, shortDay } from '../format';
import { useSession } from '../session';
import './lab.css';

type View = 'acik' | 'geciken' | 'hepsi';
const VIEWS: [View, string][] = [['acik', 'Açık işler'], ['geciken', 'Gecikenler'], ['hepsi', 'Tümü']];
const day = (d: string) => shortDay(`${d}T12:00:00+03:00`);
const tone: Record<LabStatus, string> = { HAZIRLANIYOR: '', LABDA: 'info', GELDI: 'ok', PROVA: 'info', TAKILDI: 'ok', IPTAL: 'muted' };
const tl = (k: number | null) => (k == null ? '' : (k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }));

export function StatusBadge({ s }: { s: LabStatus }) {
  return <span className={`badge tiny ${tone[s]}`}>{LAB_STATUS_LABELS[s]}</span>;
}

/** L-01 iş listesi · L-02 yeni iş emri · L-03 iş detayı ve durum · L-04 kurye çıktısı. */
export function LabPage({ meta, onAppointment }: { meta: MetaView | null; onAppointment(p: PatientSummary, date: string): void }) {
  const { can } = useSession();
  const changed = useDataVersion();
  const [view, setView] = useState<View>('acik');
  const [labId, setLabId] = useState('');
  const [labs, setLabs] = useState<LabView[]>([]);
  const [list, setList] = useState<LabOrderView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState(false);

  const loadLabs = useCallback(() => api.labs().then(setLabs, (e) => setError(e.message)), []);
  const load = useCallback(() => {
    setList(null);
    api.labOrders({ view, labId: labId || undefined }).then(setList, (e) => setError(e.message));
  }, [view, labId, changed]);
  useEffect(() => { loadLabs(); }, [loadLabs]);
  useEffect(load, [load]);

  const total = list?.reduce((s, o) => s + (o.costKurus ?? 0), 0) ?? 0;

  return (
    <section className="page lab-page">
      <header className="page-head">
        <div>
          <h1>Laboratuvar</h1>
          <p>İş emirleri, teslim tarihleri ve prova randevuları. Durumu laboratuvardan haber geldikçe güncelleyin.</p>
        </div>
        <div className="row">
          {can('ayar:yonet') && <button className="btn" onClick={() => setManaging(true)}><Settings2 size={16} strokeWidth={1.5} />Laboratuvarlar</button>}
          <button className="btn primary" onClick={() => setCreating(true)}><Plus size={16} strokeWidth={1.5} />Yeni iş emri</button>
        </div>
      </header>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="glass card">
        <div className="row lab-filters">
          <div className="seg" role="group" aria-label="İş durumu">
            {VIEWS.map(([v, l]) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{l}</button>)}
          </div>
          <Select aria-label="Laboratuvar" value={labId} onChange={(e) => setLabId(e.target.value)}>
            <option value="">Tüm laboratuvarlar</option>
            {labs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </div>
        <div className="table-wrap">
          <table className="appt-table">
            <thead><tr><th>No</th><th>Hasta</th><th>İş</th><th>Laboratuvar</th><th>Hekim</th><th>Durum</th><th>Teslim</th><th>Prova önerisi</th><th className="num">Maliyet</th></tr></thead>
            <tbody>
              {list?.map((o) => (
                <tr key={o.id} className={`clickable ${o.lateDays ? 'late' : ''}`} onClick={() => setOpen(o.id)}>
                  <td className="num">#{o.no}</td>
                  <td><PatientName id={o.patient.id} name={o.patient.name} /></td>
                  <td>{o.workType}{o.teeth && <small className="muted block">Diş {o.teeth}{o.shade && ` · ${o.shade}`}</small>}</td>
                  <td>{o.lab.name}</td>
                  <td>{o.doctor.name}</td>
                  <td><StatusBadge s={o.status} /></td>
                  <td className="num">{day(o.dueDate)}{o.lateDays > 0 && <span className="badge tiny warn">{o.lateDays} gün gecikti</span>}</td>
                  <td className="num">{o.fitting ? `${day(o.fitting.from)} – ${day(o.fitting.to)}` : '–'}</td>
                  <td className="num">{o.costKurus != null ? formatTRY(o.costKurus) : '–'}</td>
                </tr>
              ))}
            </tbody>
            {!!list?.length && <tfoot><tr><td colSpan={8}>{list.length} iş</td><td className="num">{formatTRY(total)}</td></tr></tfoot>}
          </table>
        </div>
        {list && !list.length && <p className="muted">Bu filtrede iş yok.</p>}
      </div>

      {creating && meta && <NewLabOrder meta={meta} labs={labs} onClose={() => setCreating(false)} onSaved={(o) => { setCreating(false); load(); setOpen(o.id); }} />}
      {open && <LabOrderSheet id={open} labs={labs} onClose={() => setOpen(null)} onChanged={load} onAppointment={onAppointment} />}
      {managing && <LabsDialog onClose={() => { setManaging(false); loadLabs(); }} />}
    </section>
  );
}

/** Genel Bakış'taki uyarı: teslimi geçen işler (hekim kendi işlerini görür). */
export function LabAlerts() {
  const [list, setList] = useState<LabOrderView[]>([]);
  useEffect(() => { api.labAlerts().then(setList, () => setList([])); }, []);
  if (!list.length) return null;
  return (
    <div className="alert warn lab-alert" role="status">
      <AlertTriangle size={16} strokeWidth={1.5} />
      <span>
        {list.length} laboratuvar işi gecikti:{' '}
        {list.slice(0, 3).map((o, i) => <Fragment key={o.id}>{i > 0 && '; '}<PatientName id={o.patient.id} name={o.patient.name} /> · {o.workType} ({o.lab.name}, {o.lateDays} gün)</Fragment>)}
        {list.length > 3 && ` ve ${list.length - 3} iş daha`}. Laboratuvarı arayın.
      </span>
      <a className="btn small" href="#lab">Laboratuvar</a>
    </div>
  );
}

function Field({ id, label, err, children }: { id: string; label: string; err?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {err && <small className="err">{err}</small>}
    </div>
  );
}

function Dialog({ title, onClose, onSubmit, children, wide }: { title: string; onClose(): void; onSubmit?(e: FormEvent): void; children: ReactNode; wide?: boolean }) {
  const Tag = onSubmit ? 'form' : 'div';
  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <Tag className={`dialog ${wide ? 'wide' : ''}`} onSubmit={onSubmit} role="dialog" aria-modal="true" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {children}
        </Tag>
      </div>
    </Portal>
  );
}

/** L-02: yeni iş emri. Laboratuvarı hekim seçer; plan kalemi seçilirse iş türü ve diş dolar. */
function NewLabOrder({ meta, labs, onClose, onSaved }: { meta: MetaView; labs: LabView[]; onClose(): void; onSaved(o: LabOrderView): void }) {
  const { user } = useSession();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PatientSummary[]>([]);
  const [patient, setPatient] = useState<PatientSummary | null>(null);
  const [items, setItems] = useState<PlanProgressItem[]>([]);
  const mine = meta.doctors.some((d) => d.id === user?.id) ? user!.id : '';
  const [f, setF] = useState({ doctorId: mine, labId: '', planItemId: '', workType: '', teeth: '', shade: '', note: '', dueDate: addDays(clinicDate(), 7), cost: '', sendNow: true });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => api.searchPatients(q).then(setResults, () => setResults([])), 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (patient) api.progress(patient.id).then((p) => setItems(p.items.filter((i) => !i.completed)), () => setItems([]));
  }, [patient]);

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const pick = (id: string) => {
    const it = items.find((i) => i.planItemId === id);
    setF({ ...f, planItemId: id, workType: it ? it.name : f.workType, teeth: it?.tooth ? String(it.tooth) : f.teeth });
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!patient) return setError('Hasta seçin.');
    const costKurus = f.cost.trim() ? parseTlToKurus(f.cost) : null;
    if (f.cost.trim() && (costKurus == null || costKurus < 0)) return setFields({ costKurus: 'Tutar geçersiz' });
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.createLabOrder({
        patientId: patient.id, doctorId: f.doctorId, labId: f.labId, planItemId: f.planItemId || null, workType: f.workType, teeth: f.teeth || null,
        shade: f.shade || null, note: f.note || null, dueDate: f.dueDate, costKurus, sendNow: f.sendNow,
      }));
    } catch (err) {
      setError((err as Error).message);
      if (err instanceof ApiError) setFields(Object.fromEntries(err.fields.map((x) => [x.field, x.message])));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Yeni iş emri" onClose={onClose} onSubmit={submit} wide>
      {error && <div className="alert" role="alert">{error}</div>}
      <fieldset className="na-section">
        <legend>Hasta</legend>
        {patient ? (
          <div className="picked">
            <div><strong>{patient.firstName} {patient.lastName}</strong><small>{phone(patient.phone)}</small></div>
            <button type="button" className="btn small" onClick={() => { setPatient(null); setItems([]); setQ(''); }}>Değiştir</button>
          </div>
        ) : (
          <>
            <Field id="lo-q" label="Ad, soyad ya da telefon ile ara"><input id="lo-q" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" autoFocus /></Field>
            {results.length > 0 && (
              <ul className="results">
                {results.map((r) => <li key={r.id}><button type="button" onClick={() => setPatient(r)}><strong>{r.firstName} {r.lastName}</strong><small>{phone(r.phone)}</small></button></li>)}
              </ul>
            )}
          </>
        )}
      </fieldset>
      <fieldset className="na-section lab-grid">
        <legend>İş</legend>
        {items.length > 0 && (
          <Field id="lo-item" label="Plan kalemi (isteğe bağlı)">
            <Select id="lo-item" value={f.planItemId} onChange={(e) => pick(e.target.value)}>
              <option value="">Plandan seçmeden</option>
              {items.map((i) => <option key={i.planItemId} value={i.planItemId}>{i.tooth ? `${i.tooth} · ` : ''}{i.name} ({i.planTitle})</option>)}
            </Select>
          </Field>
        )}
        <Field id="lo-work" label="İşin türü" err={fields.workType}><input id="lo-work" value={f.workType} onChange={set('workType')} placeholder="Ör. Zirkonyum kron" required /></Field>
        <Field id="lo-teeth" label="Diş(ler)" err={fields.teeth}><input id="lo-teeth" value={f.teeth} onChange={set('teeth')} placeholder="Ör. 36 ya da 14-16" /></Field>
        <Field id="lo-shade" label="Renk" err={fields.shade}><input id="lo-shade" value={f.shade} onChange={set('shade')} placeholder="Ör. A2" /></Field>
        <Field id="lo-doc" label="Hekim" err={fields.doctorId}>
          <Select id="lo-doc" value={f.doctorId} onChange={set('doctorId')} required>
            <option value="">Seçin</option>
            {meta.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field id="lo-lab" label="Laboratuvar (hekim seçer)" err={fields.labId}>
          <Select id="lo-lab" value={f.labId} onChange={set('labId')} required>
            <option value="">Seçin</option>
            {labs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </Field>
        <Field id="lo-due" label="İstenen teslim" err={fields.dueDate}><DateInput id="lo-due" min={clinicDate()} value={f.dueDate} onChange={set('dueDate')} required /></Field>
        <Field id="lo-cost" label="Lab maliyeti (₺)" err={fields.costKurus}><input id="lo-cost" inputMode="decimal" value={f.cost} onChange={set('cost')} placeholder="Ör. 1.500" /></Field>
        <Field id="lo-note" label="Laboratuvara not" err={fields.note}><textarea id="lo-note" rows={2} value={f.note} onChange={set('note')} /></Field>
        {f.dueDate && <p className="muted full">Prova randevusu teslimden {LAB_FITTING_BUFFER_DAYS.min}–{LAB_FITTING_BUFFER_DAYS.max} gün sonra önerilir: {day(addDays(f.dueDate, LAB_FITTING_BUFFER_DAYS.min))} – {day(addDays(f.dueDate, LAB_FITTING_BUFFER_DAYS.max))}.</p>}
        <label className="check full"><input type="checkbox" checked={f.sendNow} onChange={(e) => setF({ ...f, sendNow: e.target.checked })} />Ölçü bugün kuryeyle gidiyor (durum: Laboratuvarda)</label>
      </fieldset>
      <footer className="row end">
        <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
        <button className="btn primary" disabled={busy}>Kaydet</button>
      </footer>
    </Dialog>
  );
}

/** L-03: iş detayı, durum güncelleme, geçmiş; L-04 kurye çıktısı buradan alınır. */
function LabOrderSheet({ id, labs, onClose, onChanged, onAppointment }: { id: string; labs: LabView[]; onClose(): void; onChanged(): void; onAppointment(p: PatientSummary, date: string): void }) {
  const { can, user } = useSession();
  const [o, setO] = useState<LabOrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [due, setDue] = useState('');
  const [edit, setEdit] = useState<{ labId: string; dueDate: string; cost: string } | null>(null);
  const [printing, setPrinting] = useState(false);
  const doctor = !!user && ['YONETICI', 'HEKIM', 'GECE_HEKIMI'].includes(user.role);

  useEffect(() => { api.labOrder(id).then(setO, (e) => setError(e.message)); }, [id]);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    requestAnimationFrame(() => window.print());
    return () => window.removeEventListener('afterprint', done);
  }, [printing]);

  async function run(p: Promise<LabOrderView>) {
    setError(null);
    try {
      setO(await p);
      setNote('');
      setDue('');
      setEdit(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function appointment() {
    if (!o?.fitting) return;
    try {
      const p = await api.getPatient(o.patient.id);
      onAppointment({ id: p.id, firstName: p.firstName, lastName: p.lastName, phone: p.phone, nationalId: p.nationalId, noShowCount: p.noShowCount }, o.fitting.from);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const next = o ? LAB_TRANSITIONS[o.status] : [];
  const resend = !!o && o.status !== 'HAZIRLANIYOR' && next.includes('LABDA');
  const closed = !!o && (o.status === 'TAKILDI' || o.status === 'IPTAL');

  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <aside className="dialog sheet-panel lab-sheet" role="dialog" aria-modal="true" aria-label="İş emri">
          <header>
            <h2>{o ? `#${o.no} · ${o.workType}` : 'İş emri'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          {o && (
            <>
              <div className="row"><StatusBadge s={o.status} />{o.lateDays > 0 && <span className="badge tiny warn">{o.lateDays} gün gecikti</span>}</div>
              <dl className="lab-facts">
                <dt>Hasta</dt><dd><PatientName id={o.patient.id} name={o.patient.name} /></dd>
                <dt>Hekim</dt><dd>{o.doctor.name}</dd>
                <dt>Laboratuvar</dt><dd>{o.lab.name}</dd>
                <dt>Diş / renk</dt><dd>{o.teeth ?? '–'} / {o.shade ?? '–'}</dd>
                <dt>Gönderildi</dt><dd>{o.sentAt ? day(o.sentAt) : 'Henüz gönderilmedi'}</dd>
                <dt>İstenen teslim</dt><dd>{day(o.dueDate)}</dd>
                <dt>Teslim alındı</dt><dd>{o.deliveredAt ? day(o.deliveredAt) : '–'}</dd>
                <dt>Maliyet</dt><dd>{o.costKurus != null ? formatTRY(o.costKurus) : '–'}</dd>
                {o.note && <><dt>Not</dt><dd>{o.note}</dd></>}
              </dl>

              {o.fitting && (
                <div className="glass card lab-fitting">
                  <div><b>Prova önerisi</b><small className="muted block">Teslimden {LAB_FITTING_BUFFER_DAYS.min}–{LAB_FITTING_BUFFER_DAYS.max} gün sonra: {day(o.fitting.from)} – {day(o.fitting.to)}</small></div>
                  {can('randevu:yaz') && <button className="btn small" onClick={appointment}><CalendarPlus size={14} strokeWidth={1.5} />Prova randevusu ver</button>}
                </div>
              )}

              {!closed && (
                <fieldset className="na-section">
                  <legend>Durumu güncelle</legend>
                  <Field id="ls-note" label="Not (isteğe bağlı)"><input id="ls-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ör. Lab aradı, yarın gelir" /></Field>
                  {resend && <Field id="ls-due" label="Laba geri gönderirken yeni teslim tarihi"><DateInput id="ls-due" min={clinicDate()} value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
                  <div className="row wrap">
                    {next.map((s) => (
                      <button key={s} className={`btn small ${s === 'IPTAL' ? 'danger' : ''}`} onClick={() => run(api.setLabStatus(o.id, { status: s, note: note || null, dueDate: s === 'LABDA' ? due || null : null }))}>
                        {s === 'LABDA' ? (resend ? 'Laba geri gönder' : 'Laba gönderildi') : LAB_STATUS_LABELS[s]}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              {!closed && (edit ? (
                <fieldset className="na-section lab-grid">
                  <legend>Düzenle</legend>
                  {doctor && o.status === 'HAZIRLANIYOR' && (
                    <Field id="le-lab" label="Laboratuvar">
                      <Select id="le-lab" value={edit.labId} onChange={(e) => setEdit({ ...edit, labId: e.target.value })}>{labs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
                    </Field>
                  )}
                  <Field id="le-due" label="İstenen teslim"><DateInput id="le-due" value={edit.dueDate} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value })} /></Field>
                  <Field id="le-cost" label="Lab maliyeti (₺)"><input id="le-cost" inputMode="decimal" value={edit.cost} onChange={(e) => setEdit({ ...edit, cost: e.target.value })} /></Field>
                  <div className="row end full">
                    <button className="btn small" onClick={() => setEdit(null)}>Vazgeç</button>
                    <button className="btn small primary" onClick={() => run(api.updateLabOrder(o.id, {
                      ...(edit.labId !== o.lab.id ? { labId: edit.labId } : {}), dueDate: edit.dueDate, costKurus: edit.cost.trim() ? parseTlToKurus(edit.cost) : null,
                    }))}>Kaydet</button>
                  </div>
                </fieldset>
              ) : (
                <button className="btn small" onClick={() => setEdit({ labId: o.lab.id, dueDate: o.dueDate, cost: tl(o.costKurus) })}>Teslim tarihi / maliyet düzenle</button>
              ))}

              <section>
                <h3>Geçmiş</h3>
                <ol className="lab-events">
                  {o.events.map((e, i) => <li key={i}><StatusBadge s={e.status} /> <span>{shortDay(e.at)} · {e.by}</span>{e.note && <small className="muted block">{e.note}</small>}</li>)}
                </ol>
              </section>
              <footer className="row end">
                <button className="btn" onClick={() => setPrinting(true)}><Printer size={16} strokeWidth={1.5} />Kurye çıktısı</button>
              </footer>
              {printing && <CourierSlip o={o} lab={labs.find((l) => l.id === o.lab.id)} />}
            </>
          )}
        </aside>
      </div>
    </Portal>
  );
}

/** L-04: kurye fişi. KVKK gereği hasta yalnız baş harfleriyle yazılır; maliyet basılmaz. */
function CourierSlip({ o, lab }: { o: LabOrderView; lab?: LabView }) {
  const initials = o.patient.name.split(/\s+/).map((w) => `${w[0]}.`).join(' ');
  return createPortal(
    <div className="lab-slip">
      <h1><FlaskConical size={18} strokeWidth={1.5} /> Dentclub · Laboratuvar iş emri #{o.no}</h1>
      <table>
        <tbody>
          <tr><th>Laboratuvar</th><td>{o.lab.name}{lab?.phone && ` · ${phone(lab.phone)}`}</td></tr>
          <tr><th>Hekim</th><td>{o.doctor.name}</td></tr>
          <tr><th>Hasta</th><td>{initials} (iş no #{o.no})</td></tr>
          <tr><th>İş</th><td>{o.workType}</td></tr>
          <tr><th>Diş(ler)</th><td>{o.teeth ?? '–'}</td></tr>
          <tr><th>Renk</th><td>{o.shade ?? '–'}</td></tr>
          <tr><th>Gönderim</th><td>{day(o.sentAt ?? clinicDate())}</td></tr>
          <tr><th>İstenen teslim</th><td>{day(o.dueDate)}</td></tr>
          {o.note && <tr><th>Not</th><td>{o.note}</td></tr>}
        </tbody>
      </table>
      <div className="sign"><div>Teslim eden (klinik)</div><div>Kurye</div><div>Teslim alan (lab)</div></div>
    </div>,
    document.body,
  );
}

/** Ayarlar: laboratuvar listesi (yalnız yönetici). */
function LabsDialog({ onClose }: { onClose(): void }) {
  const [labs, setLabs] = useState<LabView[]>([]);
  const [f, setF] = useState<{ id?: string; name: string; phone: string; contact: string; active: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.labs(true).then(setLabs, (e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!f) return;
    try {
      await api.saveLab({ name: f.name, phone: f.phone || null, contact: f.contact || null, active: f.active }, f.id);
      setF(null);
      setError(null);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Dialog title="Laboratuvarlar" onClose={onClose}>
      {error && <div className="alert" role="alert">{error}</div>}
      <ul className="lab-list">
        {labs.map((l) => (
          <li key={l.id}>
            <div><strong>{l.name}</strong>{!l.active && <span className="badge tiny muted">Pasif</span>}<small className="muted block">{[l.contact, l.phone && phone(l.phone)].filter(Boolean).join(' · ') || '–'}</small></div>
            <button className="btn small" onClick={() => setF({ id: l.id, name: l.name, phone: l.phone ?? '', contact: l.contact ?? '', active: l.active })}>Düzenle</button>
          </li>
        ))}
      </ul>
      {f ? (
        <form className="na-section lab-grid" onSubmit={save}>
          <Field id="lb-name" label="Ad"><input id="lb-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
          <Field id="lb-contact" label="Yetkili"><input id="lb-contact" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field>
          <Field id="lb-phone" label="Telefon"><input id="lb-phone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Aktif</label>
          <div className="row end full"><button type="button" className="btn small" onClick={() => setF(null)}>Vazgeç</button><button className="btn small primary">Kaydet</button></div>
        </form>
      ) : (
        <button className="btn small" onClick={() => setF({ name: '', phone: '', contact: '', active: true })}><Plus size={14} strokeWidth={1.5} />Laboratuvar ekle</button>
      )}
    </Dialog>
  );
}
