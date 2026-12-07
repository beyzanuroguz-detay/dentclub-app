import {
  ANAMNESIS_ALLERGIES, DRUGS, rxBoxes, rxConflicts, rxRoman,
  type AnamnesisData, type PrescriptionView, type RxItem, type RxTemplate,
} from '@dentclub/shared';
import { MessageSquare, Pencil, Plus, Printer, Trash2, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { Portal } from './Portal';
import './rx.css';

const blank = (): RxItem => ({ name: '', boxes: 1, usage: '', note: null });
const dt = (s: string) => new Date(s).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' });

/** Hasta kartı > Reçeteler (E-02, E-03). e-Reçete entegrasyonu faz 3. */
export function PrescriptionsTab({ patientId, onToast }: { patientId: string; onToast(t: string): void }) {
  const { user } = useSession();
  const doctor = !!user && ['YONETICI', 'HEKIM', 'GECE_HEKIMI'].includes(user.role);
  const [list, setList] = useState<PrescriptionView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [printing, setPrinting] = useState<PrescriptionView | null>(null);
  const load = () => api.prescriptions(patientId).then(setList, (e) => setError(e.message));
  useEffect(() => { load(); }, [patientId]);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    requestAnimationFrame(() => window.print());
    return () => window.removeEventListener('afterprint', done);
  }, [printing]);
  async function sms(r: PrescriptionView) {
    try {
      await api.sendPrescriptionSms(r.id);
      onToast('Reçete SMS kuyruğuna alındı.');
      load();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <div className="glass card">
      <div className="card-head">
        <div><h2>Reçeteler</h2><span className="muted">Alerji ve kullandığı ilaçlarla çakışma yazarken kontrol edilir.</span></div>
        {doctor && <button className="btn primary small" onClick={() => setWriting(true)}><Plus size={14} strokeWidth={1.5} />Reçete yaz</button>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {list?.length === 0 && <p className="muted">Henüz reçete yok.</p>}
      <ul className="tpl-list">
        {list?.map((r) => (
          <li key={r.id}>
            <div>
              <strong>#{r.no} · {r.diagnosis}</strong> <small className="muted">{dt(r.createdAt)} · {r.doctor.name}</small>
              <small className="muted block">{r.items.map((i) => `${i.name} ${i.usage}`).join(' · ')}</small>
              {r.overrideReason && <small className="block rx-warn">⚠ {r.conflicts.map((c) => c.message).join('; ')} — gerekçe: {r.overrideReason}</small>}
            </div>
            <span className={`badge tiny ${r.smsAt ? 'ok' : 'muted'}`}>{r.smsAt ? 'SMS gönderildi' : 'SMS yok'}</span>
            <button className="icon-btn small plain" onClick={() => sms(r)} aria-label="SMS gönder" title="Hastaya SMS"><MessageSquare size={14} strokeWidth={1.5} /></button>
            <button className="icon-btn small plain" onClick={() => setPrinting(r)} aria-label="Yazdır" title="Yazdır"><Printer size={14} strokeWidth={1.5} /></button>
          </li>
        ))}
      </ul>
      {writing && <WriteRx patientId={patientId} onClose={() => setWriting(false)} onSaved={(r, then) => {
        setWriting(false);
        load();
        onToast(`Reçete #${r.no} kaydedildi.`);
        if (then === 'print') setPrinting(r);
        if (then === 'sms') sms(r);
      }} />}
      {printing && <RxPrint r={printing} />}
    </div>
  );
}

function WriteRx({ patientId, onClose, onSaved }: { patientId: string; onClose(): void; onSaved(r: PrescriptionView, then: 'print' | 'sms' | null): void }) {
  const [tpls, setTpls] = useState<RxTemplate[]>([]);
  const [an, setAn] = useState<AnamnesisData | null>(null);
  const [diagnosis, setDiagnosis] = useState('');
  const [items, setItems] = useState<RxItem[]>([blank()]);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.rxTemplates().then(setTpls, () => {});
    api.anamnesis(patientId).then((v) => setAn(v.current?.data ?? null), () => {});
  }, [patientId]);
  const conflicts = rxConflicts(items, an);
  const set = (i: number, p: Partial<RxItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...p } : it)));
  async function save(then: 'print' | 'sms' | null, e?: FormEvent) {
    e?.preventDefault();
    setBusy(true); setErrors({}); setError(null);
    try {
      const r = await api.createPrescription(patientId, { diagnosis, items: items.filter((i) => i.name.trim()), overrideReason: reason || null });
      onSaved(r, then);
    } catch (err) {
      if (err instanceof ApiError) { setErrors(Object.fromEntries(err.fields.map((f) => [f.field, f.message]))); setError(err.message); }
      else setError('Kaydedilemedi.');
      setBusy(false);
    }
  }
  const allergies = an ? [...an.allergies.map((a) => ANAMNESIS_ALLERGIES[a]), an.allergiesOther.trim()].filter(Boolean) : [];
  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog sheet-panel rx-sheet" onSubmit={(e) => save(null, e)} role="dialog" aria-modal="true" aria-labelledby="rx-title" noValidate>
          <header>
            <h2 id="rx-title">Reçete yaz</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          <div className="rx-anam">
            <div><small className="muted">Alerji</small><p>{an ? (allergies.length ? allergies.join(', ') : 'Yok') : 'Anamnez yok'}</p></div>
            <div><small className="muted">Kullandığı ilaçlar</small><p>{an?.medications.trim() || '—'}</p></div>
          </div>
          {error && <div className="alert" role="alert">{error}</div>}
          {tpls.length > 0 && (
            <div className="var-chips" aria-label="Şablonlar">
              {tpls.map((t) => <button key={t.id} type="button" className="chip" onClick={() => { setDiagnosis(t.diagnosis); setItems(t.items.map((i) => ({ ...i }))); }}>{t.name}</button>)}
            </div>
          )}
          <div className="field"><label htmlFor="rx-d">Tanı</label><input id="rx-d" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />{errors.diagnosis && <span className="err">{errors.diagnosis}</span>}</div>
          <datalist id="rx-drugs">{DRUGS.map((d) => <option key={d.name} value={d.name} />)}</datalist>
          {items.map((it, i) => (
            <div className="rx-row" key={i}>
              <span className="rx-no">{rxRoman(i + 1)}</span>
              <div className="field"><label htmlFor={`rx-n${i}`}>İlaç</label><input id={`rx-n${i}`} list="rx-drugs" value={it.name} onChange={(e) => set(i, { name: e.target.value })} />{errors[`items.${i}.name`] && <span className="err">{errors[`items.${i}.name`]}</span>}</div>
              <div className="field"><label htmlFor={`rx-b${i}`}>Kutu</label><input id={`rx-b${i}`} type="number" min={1} max={10} value={it.boxes} onChange={(e) => set(i, { boxes: Number(e.target.value) })} /></div>
              <div className="field"><label htmlFor={`rx-u${i}`}>Kullanım</label><input id={`rx-u${i}`} placeholder="2x1" value={it.usage} onChange={(e) => set(i, { usage: e.target.value })} />{errors[`items.${i}.usage`] && <span className="err">{errors[`items.${i}.usage`]}</span>}</div>
              <div className="field"><label htmlFor={`rx-o${i}`}>Not</label><input id={`rx-o${i}`} placeholder="Tok karnına" value={it.note ?? ''} onChange={(e) => set(i, { note: e.target.value || null })} /></div>
              <button type="button" className="icon-btn small plain" onClick={() => setItems(items.length > 1 ? items.filter((_, j) => j !== i) : [blank()])} aria-label="İlacı sil"><Trash2 size={14} strokeWidth={1.5} /></button>
            </div>
          ))}
          {errors.items && <span className="err">{errors.items}</span>}
          {items.length < 10 && <button type="button" className="btn small" onClick={() => setItems([...items, blank()])}><Plus size={14} strokeWidth={1.5} />İlaç ekle</button>}
          {conflicts.length > 0 && (
            <div className="alert rx-conflict" role="alert">
              <strong>⚠ Çakışma</strong>
              <ul>{conflicts.map((c, i) => <li key={i}><b>{c.item}</b>: {c.message}</li>)}</ul>
              <div className="field"><label htmlFor="rx-r">Devam etmek için gerekçe (kayda girer)</label><input id="rx-r" value={reason} onChange={(e) => setReason(e.target.value)} />{errors.overrideReason && <span className="err">{errors.overrideReason}</span>}</div>
            </div>
          )}
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button type="button" className="btn" disabled={busy} onClick={() => save('sms')}>Kaydet ve SMS</button>
            <button type="button" className="btn" disabled={busy} onClick={() => save('print')}>Kaydet ve yazdır</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}

/** Kâğıt reçete düzeni (klinik örneği). */
function RxPrint({ r }: { r: PrescriptionView }) {
  return createPortal(
    <div className="rx-print">
      <h1>REÇETE</h1>
      <table>
        <tbody>
          <tr><td><small>Hastanın Adı Soyadı</small><br />{r.patient.name}</td><td><small>Tarih</small><br />{dt(r.createdAt)}<br /><small>Protokol No</small> {r.no}</td></tr>
          <tr><td><small>T.C. Kimlik No</small><br />{r.patient.nationalId ?? ''}</td><td><small>Dr. Adı Soyadı / Kaşe</small><br />{r.doctor.name}</td></tr>
          <tr><td colSpan={2}><small>TANI</small><br />{r.diagnosis}</td></tr>
          <tr><th colSpan={2}>İLAÇLAR</th></tr>
          <tr><td colSpan={2} className="rx-lines">
            <p>Rp:</p>
            {r.items.map((it, i) => (
              <div key={i}><p>{rxRoman(i + 1)}- {it.name}</p><p className="ind">D: {rxBoxes(it.boxes)} <span>S: {it.usage}{it.note ? ` (${it.note})` : ''}</span></p></div>
            ))}
          </td></tr>
        </tbody>
      </table>
      <p className="foot">Dentclub Ağız ve Diş Sağlığı</p>
    </div>,
    document.body,
  );
}

/** Ayarlar > Reçete şablonları (E-01). */
export function RxTemplates() {
  const [list, setList] = useState<RxTemplate[] | null>(null);
  const [edit, setEdit] = useState<RxTemplate | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.rxTemplates(true).then(setList, (e) => setError(e.message));
  useEffect(() => { load(); }, []);
  return (
    <div className="glass card">
      <div className="card-head">
        <div><h2>Reçete şablonları</h2><span className="muted">Sık yazılan reçeteler; hekim reçete yazarken tek tıkla seçer.</span></div>
        <button className="btn primary small" onClick={() => setEdit('new')}><Plus size={14} strokeWidth={1.5} />Şablon ekle</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <ul className="tpl-list">
        {list?.map((t) => (
          <li key={t.id}>
            <div><strong>{t.name}</strong> <small className="muted">{t.diagnosis}</small><small className="muted block">{t.items.map((i) => `${i.name} ${i.usage}`).join(' · ')}</small></div>
            <span className={`badge tiny ${t.active ? 'ok' : 'warn'}`}>{t.active ? 'Aktif' : 'Pasif'}</span>
            <button className="icon-btn small plain" onClick={() => setEdit(t)} aria-label={`${t.name} düzenle`}><Pencil size={14} strokeWidth={1.5} /></button>
          </li>
        ))}
      </ul>
      {edit && <TplDialog initial={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function TplDialog({ initial, onClose, onSaved }: { initial: RxTemplate | null; onClose(): void; onSaved(): void }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [diagnosis, setDiagnosis] = useState(initial?.diagnosis ?? '');
  const [items, setItems] = useState<RxItem[]>(initial?.items.map((i) => ({ ...i })) ?? [blank()]);
  const [active, setActive] = useState(initial?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, p: Partial<RxItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...p } : it)));
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({}); setError(null);
    try {
      await api.saveRxTemplate({ name, diagnosis, items: items.filter((i) => i.name.trim()), active }, initial?.id);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) { setErrors(Object.fromEntries(err.fields.map((f) => [f.field, f.message]))); setError(err.message); }
      else setError('Kaydedilemedi.');
    }
  }
  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog sheet-panel rx-sheet" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="rt-title" noValidate>
          <header>
            <h2 id="rt-title">{initial ? 'Şablonu düzenle' : 'Yeni reçete şablonu'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="grid2">
            <div className="field"><label htmlFor="rt-n">Şablon adı</label><input id="rt-n" value={name} onChange={(e) => setName(e.target.value)} />{errors.name && <span className="err">{errors.name}</span>}</div>
            <div className="field"><label htmlFor="rt-d">Tanı</label><input id="rt-d" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />{errors.diagnosis && <span className="err">{errors.diagnosis}</span>}</div>
          </div>
          <datalist id="rt-drugs">{DRUGS.map((d) => <option key={d.name} value={d.name} />)}</datalist>
          {items.map((it, i) => (
            <div className="rx-row" key={i}>
              <span className="rx-no">{rxRoman(i + 1)}</span>
              <div className="field"><label htmlFor={`rt-i${i}`}>İlaç</label><input id={`rt-i${i}`} list="rt-drugs" value={it.name} onChange={(e) => set(i, { name: e.target.value })} /></div>
              <div className="field"><label htmlFor={`rt-b${i}`}>Kutu</label><input id={`rt-b${i}`} type="number" min={1} max={10} value={it.boxes} onChange={(e) => set(i, { boxes: Number(e.target.value) })} /></div>
              <div className="field"><label htmlFor={`rt-u${i}`}>Kullanım</label><input id={`rt-u${i}`} value={it.usage} onChange={(e) => set(i, { usage: e.target.value })} /></div>
              <div className="field"><label htmlFor={`rt-o${i}`}>Not</label><input id={`rt-o${i}`} value={it.note ?? ''} onChange={(e) => set(i, { note: e.target.value || null })} /></div>
              <button type="button" className="icon-btn small plain" onClick={() => setItems(items.length > 1 ? items.filter((_, j) => j !== i) : [blank()])} aria-label="İlacı sil"><Trash2 size={14} strokeWidth={1.5} /></button>
            </div>
          ))}
          {Object.keys(errors).some((k) => k.startsWith('items')) && <span className="err">İlaç satırlarını kontrol edin.</span>}
          {items.length < 10 && <button type="button" className="btn small" onClick={() => setItems([...items, blank()])}><Plus size={14} strokeWidth={1.5} />İlaç ekle</button>}
          <label className="check inline"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>Aktif</span></label>
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary">Kaydet</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}
