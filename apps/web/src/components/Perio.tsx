import {
  emptyPerioTooth, emptySite, PERIO_LOWER, PERIO_SITE_LABELS, PERIO_STAGES, PERIO_UPPER, perioSummary,
  type PerioExamView, type PerioSite, type PerioSiteData, type PerioTeeth, type PerioTooth,
} from '@dentclub/shared';
import { Plus } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { Sheet } from './Payments';
import './perio.css';

const dt = (s: string) => new Date(s).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' });
/** Hastanın sağı (1. ve 4. bölge) distalden meziale, solu meziyalden distale. */
const order = (tooth: number, side: 'V' | 'O'): PerioSite[] => {
  const s: PerioSite[] = side === 'V' ? ['DB', 'B', 'MB'] : ['DL', 'L', 'ML'];
  return [1, 4].includes(Math.floor(tooth / 10)) ? s : [...s].reverse();
};
const tone = (pd: number | null | undefined) => (pd == null ? '' : pd >= 6 ? 'deep' : pd >= 4 ? 'mid' : '');
const num = (v: string) => (v.trim() === '' ? null : Number(v));

/** Hasta kartı > Periodontal: cep derinliği tablosu ve yüzey bazlı detay. */
export function PerioTab({ patientId, onToast }: { patientId: string; onToast(t: string): void }) {
  const { can } = useSession();
  const [list, setList] = useState<PerioExamView[] | null>(null);
  const [sel, setSel] = useState(0);
  const [draft, setDraft] = useState<PerioTeeth | null>(null);
  const [note, setNote] = useState('');
  const [detail, setDetail] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.perioExams(patientId).then(setList, (e) => setError(e.message)); }, [patientId]);

  const shown = draft ?? list?.[sel]?.teeth ?? null;
  const prev = draft ? list?.[0]?.teeth : list?.[sel + 1]?.teeth;
  const sum = useMemo(() => (draft ? perioSummary(draft) : list?.[sel]?.summary ?? null), [draft, list, sel]);
  const setTooth = (t: number, f: (x: PerioTooth) => PerioTooth) => setDraft((d) => (d ? { ...d, [t]: f(d[t] ?? emptyPerioTooth()) } : d));
  const setSite = (t: number, s: PerioSite, patch: Partial<PerioSiteData>) =>
    setTooth(t, (x) => ({ ...x, sites: { ...x.sites, [s]: { ...(x.sites[s] ?? emptySite()), ...patch } } }));

  const start = () => {
    // Önceki ölçümdeki eksik dişler taşınır
    const base: PerioTeeth = {};
    for (const [k, v] of Object.entries(list?.[0]?.teeth ?? {})) if (v.missing) base[k] = { ...emptyPerioTooth(), missing: true };
    setDraft(base); setNote(''); setError(null);
  };
  const save = async () => {
    if (!draft) return;
    const teeth = Object.fromEntries(Object.entries(draft).filter(([, t]) => t.missing || t.mobility != null || t.furcation != null || Object.values(t.sites).some((s) => s && (s.pd != null || s.rec != null))));
    setBusy(true); setError(null);
    try {
      const e = await api.createPerioExam(patientId, { note: note || null, teeth });
      setList((l) => [e, ...(l ?? [])]); setSel(0); setDraft(null); onToast('Periodontal ölçüm kaydedildi.');
    } catch (e) {
      setError(e instanceof ApiError && e.fields.length ? e.fields.map((f) => f.message).join(' · ') : (e as Error).message);
    } finally { setBusy(false); }
  };

  if (!list) return <div className="glass card">{error ? <div className="alert" role="alert">{error}</div> : <p className="muted">Yükleniyor…</p>}</div>;
  return (
    <div className="glass card perio">
      <div className="card-head">
        <div><h2>Periodontal ölçüm</h2><span className="muted">Cep derinliği (CD), çekilme (Ç), kanama (BOP) ve yüzey detayları. Kırmızımsı: ≥4 mm, koyu: ≥6 mm.</span></div>
        {can('seans:onayla') && !draft && <button className="btn primary small" onClick={start}><Plus size={14} strokeWidth={1.5} />Yeni ölçüm</button>}
        {draft && <div className="row"><button className="btn small" onClick={() => setDraft(null)}>Vazgeç</button><button className="btn primary small" disabled={busy} onClick={save}>Kaydet</button></div>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!draft && list.length > 1 && (
        <div className="seg" role="group" aria-label="Ölçüm tarihi">
          {list.map((e, i) => <button key={e.id} aria-pressed={i === sel} onClick={() => setSel(i)}>{dt(e.at)}</button>)}
        </div>
      )}
      {!shown && <p className="muted">Henüz periodontal ölçüm yok.</p>}
      {sum && (
        <div className="pay-sum">
          <Stat label="Ölçülen yüzey" v={sum.measuredSites} />
          <Stat label="Ortalama CD" v={sum.meanPd != null ? `${sum.meanPd} mm` : '—'} />
          <Stat label="Kanama (BOP)" v={sum.bopPct != null ? `%${sum.bopPct}` : '—'} />
          <Stat label="Plak" v={sum.plaquePct != null ? `%${sum.plaquePct}` : '—'} />
          <Stat label="CD ≥4 / ≥6" v={`${sum.sites4} / ${sum.sites6}`} />
          <Stat label="En yüksek KAK" v={sum.maxCal != null ? `${sum.maxCal} mm` : '—'} hint={PERIO_STAGES[sum.stage]} />
        </div>
      )}
      {!draft && list[sel] && <p className="muted">{list[sel].doctor.name} · {dt(list[sel].at)}{list[sel].note ? ` · ${list[sel].note}` : ''}</p>}
      {shown && [PERIO_UPPER, PERIO_LOWER].map((jaw, j) => (
        <div className="perio-scroll" key={j}>
          <table className="perio-table">
            <caption className="muted">{j === 0 ? 'Üst çene' : 'Alt çene'}</caption>
            <tbody>
              {(j === 0 ? ['V:rec', 'V:pd', 'no', 'O:pd', 'O:rec'] : ['O:rec', 'O:pd', 'no', 'V:pd', 'V:rec']).map((r) => {
                if (r === 'no') return (
                  <tr key="no" className="perio-no"><th>Diş</th>{jaw.map((t) => {
                    const x = shown[t];
                    return <td key={t} className={x?.missing ? 'missing' : ''}><button type="button" className="perio-tooth" onClick={() => setDetail(t)} title="Yüzey detayı">{t}{x?.mobility ? <small> M{x.mobility}</small> : null}{x?.furcation ? <small> F{x.furcation}</small> : null}</button></td>;
                  })}</tr>
                );
                const [side, k] = r.split(':') as ['V' | 'O', 'pd' | 'rec'];
                return <tr key={r}><th>{k === 'pd' ? 'CD' : 'Ç'} ({side === 'V' ? 'vestibül' : j === 0 ? 'palatinal' : 'lingual'})</th>{jaw.map((t) => <Cells key={t} t={t} side={side} k={k} teeth={shown} prev={prev} edit={!!draft} onSite={setSite} />)}</tr>;
              })}
            </tbody>
          </table>
        </div>
      ))}
      {draft && <div className="field"><label htmlFor="perio-note">Not</label><textarea id="perio-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>}
      {detail != null && shown && <ToothDetail tooth={detail} data={shown[detail] ?? emptyPerioTooth()} edit={!!draft} onClose={() => setDetail(null)} onChange={(f) => setTooth(detail, f)} />}
    </div>
  );
}

function Stat({ label, v, hint }: { label: string; v: string | number; hint?: string }) {
  return <div className="pay-stat"><small className="muted">{label}</small><b>{v}</b>{hint && <small className="muted">{hint}</small>}</div>;
}

function Cells({ t, side, k, teeth, prev, edit, onSite }: { t: number; side: 'V' | 'O'; k: 'pd' | 'rec'; teeth: PerioTeeth; prev?: PerioTeeth; edit: boolean; onSite(t: number, s: PerioSite, p: Partial<PerioSiteData>): void }) {
  const x = teeth[t];
  if (x?.missing) return <td className="missing" />;
  return (
    <td>
      <div className="perio-cells">
        {order(t, side).map((s) => {
          const v = x?.sites[s];
          const val = v?.[k] ?? null;
          const old = prev?.[t]?.sites[s]?.pd;
          const title = `${t} ${PERIO_SITE_LABELS[s]}${k === 'pd' && old != null ? ` · önceki ${old} mm` : ''}`;
          return (
            <span key={s} className={`perio-cell ${k === 'pd' ? tone(val) : ''}`}>
              {edit ? <input inputMode="numeric" aria-label={`${title} ${k === 'pd' ? 'cep derinliği' : 'çekilme'}`} value={val ?? ''} onChange={(e) => onSite(t, s, { [k]: num(e.target.value) })} /> : <span title={title}>{val ?? '·'}</span>}
              {k === 'pd' && (edit
                ? <button type="button" className={`bop ${v?.bop ? 'on' : ''}`} aria-pressed={!!v?.bop} aria-label={`${title} kanama`} onClick={() => onSite(t, s, { bop: !v?.bop })} />
                : <i className={`bop ${v?.bop ? 'on' : ''}`} />)}
            </span>
          );
        })}
      </div>
    </td>
  );
}

/** Tek dişin yüzey bazlı detay kaydı (mobilite, furkasyon, 6 yüzey). */
function ToothDetail({ tooth, data, edit, onClose, onChange }: { tooth: number; data: PerioTooth; edit: boolean; onClose(): void; onChange(f: (x: PerioTooth) => PerioTooth): void }) {
  const set = (s: PerioSite, p: Partial<PerioSiteData>) => onChange((x) => ({ ...x, sites: { ...x.sites, [s]: { ...(x.sites[s] ?? emptySite()), ...p } } }));
  const sites = [...order(tooth, 'V'), ...order(tooth, 'O')];
  return (
    <Sheet title={`${tooth} numaralı diş`} onClose={onClose} onSubmit={(e: FormEvent) => { e.preventDefault(); onClose(); }} error={null}>
      <fieldset disabled={!edit} className="perio-detail">
        <label className="check"><input type="checkbox" checked={data.missing} onChange={(e) => onChange((x) => ({ ...x, missing: e.target.checked }))} /> Diş yok</label>
        <div className="row">
          <div className="field"><label htmlFor="pd-mob">Mobilite (0–3)</label><input id="pd-mob" inputMode="numeric" value={data.mobility ?? ''} onChange={(e) => onChange((x) => ({ ...x, mobility: num(e.target.value) }))} /></div>
          <div className="field"><label htmlFor="pd-fur">Furkasyon (0–3)</label><input id="pd-fur" inputMode="numeric" value={data.furcation ?? ''} onChange={(e) => onChange((x) => ({ ...x, furcation: num(e.target.value) }))} /></div>
        </div>
        <table className="perio-sites">
          <thead><tr><th>Yüzey</th><th>CD</th><th>Ç</th><th>KAK</th><th>Kanama</th><th>Plak</th><th>Süpürasyon</th></tr></thead>
          <tbody>
            {sites.map((s) => {
              const v = data.sites[s] ?? emptySite();
              return (
                <tr key={s}>
                  <th>{PERIO_SITE_LABELS[s]}</th>
                  <td><input inputMode="numeric" aria-label={`${PERIO_SITE_LABELS[s]} cep derinliği`} value={v.pd ?? ''} onChange={(e) => set(s, { pd: num(e.target.value) })} /></td>
                  <td><input inputMode="numeric" aria-label={`${PERIO_SITE_LABELS[s]} çekilme`} value={v.rec ?? ''} onChange={(e) => set(s, { rec: num(e.target.value) })} /></td>
                  <td className="muted">{v.pd != null ? v.pd + (v.rec ?? 0) : '—'}</td>
                  {(['bop', 'plaque', 'sup'] as const).map((k) => <td key={k}><input type="checkbox" aria-label={`${PERIO_SITE_LABELS[s]} ${k}`} checked={v[k]} onChange={(e) => set(s, { [k]: e.target.checked })} /></td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="field"><label htmlFor="pd-note">Diş notu</label><input id="pd-note" value={data.note ?? ''} onChange={(e) => onChange((x) => ({ ...x, note: e.target.value || null }))} /></div>
      </fieldset>
      <footer><button className="btn primary">Tamam</button></footer>
    </Sheet>
  );
}
