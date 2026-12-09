import { Portal } from './Portal';
import {
  ANAMNESIS_ALLERGIES,
  ANAMNESIS_DISEASES,
  ANAMNESIS_INFECTIONS,
  ANAMNESIS_MED_FLAGS,
  criticalAlerts,
  EMPTY_ANAMNESIS,
  HABIT_LEVELS,
  PREGNANCY_STATES,
  type AnamnesisData,
  type AnamnesisVersion,
  type AnamnesisView,
} from '@dentclub/shared';
import { AlertTriangle, BellRing, Check, History, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useDismiss } from './useDismiss';
import { api, ApiError } from '../api';
import { hm, shortDay } from '../format';
import { useSession } from '../session';
import './anamnesis.css';

/** Küçük uyarı rozeti (liste, pano, takvim). */
export function AlertChip({ alerts }: { alerts: string[] }) {
  if (!alerts.length) return null;
  return (
    <span className="badge warn tiny alert-chip" title={alerts.join(' · ')}>
      <AlertTriangle size={12} strokeWidth={1.75} aria-hidden="true" />
      {alerts.length === 1 ? alerts[0] : `${alerts[0]} +${alerts.length - 1}`}
    </span>
  );
}

/**
 * A-02 · Kritik uyarı etiketi: hasta adının yanında küçük ve sakin; tıklayınca detay açılır.
 * Hekim gerekçe yazarak geçebilir; geçiş o gün o hekim için geçerlidir ve loglanır.
 */
export function AlertTag({ patientId, alerts, view, onView }: { patientId: string; alerts: string[]; view: AnamnesisView | null; onView(v: AnamnesisView): void }) {
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(wrap, open, close);
  if (!alerts.length) return null;
  const ov = view?.overriddenToday;

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      onView(await api.overrideAlert(patientId, reason));
      setWriting(false);
    } catch (x) {
      setErr(x instanceof ApiError ? x.fields[0]?.message ?? x.message : 'Kaydedilemedi.');
    }
  }

  return (
    <span className="alert-tag-wrap" ref={wrap}>
      <button type="button" className={`alert-tag ${ov ? 'passed' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {ov ? <Check size={14} strokeWidth={1.75} aria-hidden="true" /> : <AlertTriangle size={14} strokeWidth={1.75} aria-hidden="true" />}
        {alerts.length} uyarı{ov ? ' · geçildi' : ''}
      </button>
      {open && (
        <div className="alert-pop" role="dialog" aria-label="Kritik uyarılar">
          <button type="button" className="icon-btn small plain pop-close" onClick={close} aria-label="Kapat"><X size={16} strokeWidth={1.25} /></button>
          <span className="label-caps">Anamnezden{view?.current ? ` · ${shortDay(view.current.at)}` : ''}</span>
          <ul>{alerts.map((a) => <li key={a}>{a}</li>)}</ul>
          {ov && <p className="muted">Bugün geçildi: “{ov.reason}” · {ov.by}, {hm(ov.at)}</p>}
          {!ov && can('seans:onayla') && !writing && <button className="btn small" onClick={() => setWriting(true)}>Gördüm, gerekçeyle geç</button>}
          {!ov && writing && (
            <form className="override" onSubmit={submit}>
              <div className="field">
                <label htmlFor="ov-reason">Gerekçe (loglanır)</label>
                <input id="ov-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ör. alerji soruldu, penisilin yazılmayacak" autoFocus />
                {err && <span className="err">{err}</span>}
              </div>
              <div className="row">
                <button type="button" className="btn small ghost" onClick={() => setWriting(false)}>Vazgeç</button>
                <button className="btn small primary">Kaydet ve geç</button>
              </div>
            </form>
          )}
        </div>
      )}
    </span>
  );
}

const yes = (list: string[], map: Record<string, string>) => list.map((k) => map[k]).join(', ');

/** A-01 · Anamnez özeti ve sürüm geçmişi (hasta kartında). */
export function AnamnesisCard({ patientId, view, onView }: { patientId: string; view: AnamnesisView | null; onView(v: AnamnesisView): void }) {
  const { can } = useSession();
  const [editing, setEditing] = useState(false);
  const [showing, setShowing] = useState<AnamnesisVersion | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  if (!view) return <div className="glass card"><p className="muted">Anamnez yükleniyor…</p></div>;
  const d = view.current?.data;

  return (
    <div className="glass card anamnesis-card">
      <div className="card-head">
        <div>
          <h2>Anamnez</h2>
          <span className="muted">
            {view.current ? `Sürüm ${view.current.version} · ${shortDay(view.current.at)} · ${view.current.by ?? ''}` : 'Henüz alınmadı'}
          </span>
        </div>
        <div className="row">
          {view.history.length > 1 && (
            <button className="btn small" onClick={() => setHistoryOpen((o) => !o)} aria-expanded={historyOpen}><History size={14} strokeWidth={1.5} />Geçmiş ({view.history.length})</button>
          )}
          {can('anamnez:yaz') && <button className="btn small primary" onClick={() => setEditing(true)}>{view.current ? 'Güncelle' : 'Anamnez al'}</button>}
        </div>
      </div>

      {view.due && (
        <div className="due" role="status">
          <BellRing size={16} strokeWidth={1.5} aria-hidden="true" />
          {view.current ? 'Anamnez 6 aydan eski: hastaya değişiklik olup olmadığını sorup güncelleyin.' : 'Bu hastanın anamnezi yok. İlk işlemden önce alınmalı.'}
        </div>
      )}

      {d && (
        <dl className="an-grid">
          <Row k="Hastalıklar" v={[yes(d.diseases, ANAMNESIS_DISEASES), d.diseasesOther].filter(Boolean).join(', ')} />
          <Row k="Düzenli ilaçlar" v={[d.medications, yes(d.medFlags, ANAMNESIS_MED_FLAGS)].filter(Boolean).join(' · ')} />
          <Row k="Alerjiler" v={[yes(d.allergies, ANAMNESIS_ALLERGIES), d.allergiesOther].filter(Boolean).join(', ')} hot={d.allergies.length > 0 || !!d.allergiesOther} />
          <Row k="Bulaşıcı hastalık" v={yes(d.infections, ANAMNESIS_INFECTIONS)} hot={d.infections.length > 0} />
          <Row k="Gebelik" v={d.pregnancy === 'YOK' ? '' : `${PREGNANCY_STATES[d.pregnancy]}${d.pregnancyWeek ? ` (${d.pregnancyWeek}. hafta)` : ''}`} hot={d.pregnancy === 'GEBE'} />
          <Row k="Ameliyat / tedavi geçmişi" v={d.surgeries} />
          <Row k="Sigara" v={d.smoking === 'YOK' ? 'Kullanmıyor' : `${HABIT_LEVELS[d.smoking]}${d.cigarettesPerDay ? `, günde ${d.cigarettesPerDay}` : ''}`} />
          <Row k="Alkol" v={HABIT_LEVELS[d.alcohol]} />
          {d.notes && <Row k="Not" v={d.notes} />}
        </dl>
      )}

      {historyOpen && (
        <ul className="an-history">
          {view.history.map((h) => (
            <li key={h.version}>
              <span className="num"><strong>Sürüm {h.version}</strong><small className="muted block">{shortDay(h.at)} · {h.by}</small></span>
              <span className="muted">{h.critical.length ? h.critical.join(' · ') : 'Kritik uyarı yok'}</span>
              <button className="btn small" onClick={() => api.anamnesisVersion(patientId, h.version).then(setShowing)}>Aç</button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <AnamnesisForm
          patientId={patientId}
          initial={d ?? EMPTY_ANAMNESIS}
          onClose={() => setEditing(false)}
          onSaved={(v) => {
            setEditing(false);
            onView(v);
          }}
        />
      )}
      {showing && <VersionDialog v={showing} onClose={() => setShowing(null)} />}
    </div>
  );
}

function Row({ k, v, hot }: { k: string; v: string; hot?: boolean }) {
  return (
    <div className={`kv ${hot ? 'hot' : ''}`}>
      <dt>{k}</dt>
      <dd className={v ? '' : 'muted'}>{v || 'Yok'}</dd>
    </div>
  );
}

function VersionDialog({ v, onClose }: { v: AnamnesisVersion; onClose(): void }) {
  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="vd-title">
          <header>
            <h2 id="vd-title">Anamnez · sürüm {v.version}</h2>
            <button className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          <p className="muted" style={{ margin: 0 }}>{shortDay(v.at)} {hm(v.at)} · {v.by}. Eski sürümler değiştirilemez.</p>
          <dl className="an-grid">
            <Row k="Hastalıklar" v={[yes(v.data.diseases, ANAMNESIS_DISEASES), v.data.diseasesOther].filter(Boolean).join(', ')} />
            <Row k="Düzenli ilaçlar" v={[v.data.medications, yes(v.data.medFlags, ANAMNESIS_MED_FLAGS)].filter(Boolean).join(' · ')} />
            <Row k="Alerjiler" v={[yes(v.data.allergies, ANAMNESIS_ALLERGIES), v.data.allergiesOther].filter(Boolean).join(', ')} />
            <Row k="Bulaşıcı hastalık" v={yes(v.data.infections, ANAMNESIS_INFECTIONS)} />
            <Row k="Gebelik" v={v.data.pregnancy === 'YOK' ? '' : PREGNANCY_STATES[v.data.pregnancy]} />
            <Row k="Ameliyat / tedavi geçmişi" v={v.data.surgeries} />
            <Row k="Sigara / alkol" v={`${HABIT_LEVELS[v.data.smoking]} / ${HABIT_LEVELS[v.data.alcohol]}`} />
          </dl>
          <p><strong>Kritik uyarılar:</strong> {v.critical.length ? v.critical.join(' · ') : 'Yok'}</p>
        </div>
      </div>
    </Portal>
  );
}

type Keys<T> = (keyof T & string)[];

function Chips<T extends Record<string, string>>({ map, value, onChange, hot }: { map: T; value: Keys<T>; onChange(v: Keys<T>): void; hot?: boolean }) {
  return (
    <div className="chips">
      {(Object.keys(map) as Keys<T>).map((k) => {
        const on = value.includes(k);
        return (
          <button key={k} type="button" className={`chip ${on ? 'on' : ''} ${hot ? 'hot' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}>
            {on && <Check size={13} strokeWidth={2} aria-hidden="true" />}
            {map[k]}
          </button>
        );
      })}
    </div>
  );
}

function Seg<T extends Record<string, string>>({ map, value, onChange, label }: { map: T; value: keyof T; onChange(v: keyof T & string): void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {(Object.keys(map) as (keyof T & string)[]).map((k) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{map[k]}</button>
      ))}
    </div>
  );
}

/** Anamnez formu. Her kayıt yeni sürüm açar; mevcut bilgiler başlangıç olarak gelir. */
export function AnamnesisForm<V = AnamnesisView>({ patientId, initial, onClose, onSaved, save, hint }: { patientId: string; initial: AnamnesisData; onClose(): void; onSaved(v: V): void; save?(d: AnamnesisData): Promise<V>; hint?: string }) {
  const [d, setD] = useState<AnamnesisData>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof AnamnesisData>(k: K, v: AnamnesisData[K]) => setD((x) => ({ ...x, [k]: v }));
  const preview = criticalAlerts(d);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      onSaved(save ? await save(d) : ((await api.saveAnamnesis(patientId, d)) as V));
    } catch (x) {
      setError(x instanceof ApiError ? [x.message, ...x.fields.map((f) => f.message)].join(' ') : 'Kaydedilemedi.');
      setBusy(false);
    }
  }

  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog sheet-panel anamnesis-form" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="af-title">
          <header>
            <h2 id="af-title">Anamnez</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          <p className="muted" style={{ margin: 0 }}>{hint ?? 'Hastaya tek tek sorun. Kayıt yeni sürüm olarak saklanır; önceki sürüm silinmez.'}</p>
          {error && <div className="alert" role="alert">{error}</div>}

          <Section title="Hastalıklar">
            <Chips map={ANAMNESIS_DISEASES} value={d.diseases} onChange={(v) => set('diseases', v)} />
            <Text id="af-do" label="Diğer hastalıklar" value={d.diseasesOther} onChange={(v) => set('diseasesOther', v)} />
          </Section>
          <Section title="Düzenli kullandığı ilaçlar">
            <Text id="af-med" label="İlaç adları ve dozları" value={d.medications} onChange={(v) => set('medications', v)} area />
            <Chips map={ANAMNESIS_MED_FLAGS} value={d.medFlags} onChange={(v) => set('medFlags', v)} hot />
          </Section>
          <Section title="Alerjiler">
            <Chips map={ANAMNESIS_ALLERGIES} value={d.allergies} onChange={(v) => set('allergies', v)} hot />
            <Text id="af-ao" label="Diğer alerjiler" value={d.allergiesOther} onChange={(v) => set('allergiesOther', v)} />
          </Section>
          <Section title="Bulaşıcı hastalık">
            <Chips map={ANAMNESIS_INFECTIONS} value={d.infections} onChange={(v) => set('infections', v)} hot />
          </Section>
          <Section title="Gebelik">
            <div className="row">
              <Seg map={PREGNANCY_STATES} value={d.pregnancy} onChange={(v) => set('pregnancy', v)} label="Gebelik" />
              {d.pregnancy === 'GEBE' && (
                <input className="mini" type="number" min={1} max={42} aria-label="Gebelik haftası" placeholder="Hafta" value={d.pregnancyWeek ?? ''} onChange={(e) => set('pregnancyWeek', e.target.value ? Number(e.target.value) : null)} />
              )}
            </div>
          </Section>
          <Section title="Ameliyat / tedavi geçmişi">
            <Text id="af-sur" label="Geçirdiği ameliyatlar, hastane yatışları" value={d.surgeries} onChange={(v) => set('surgeries', v)} area />
          </Section>
          <Section title="Alışkanlıklar">
            <div className="row">
              <span className="muted habit">Sigara</span>
              <Seg map={HABIT_LEVELS} value={d.smoking} onChange={(v) => set('smoking', v)} label="Sigara" />
              {d.smoking !== 'YOK' && (
                <input className="mini" type="number" min={0} max={100} aria-label="Günde kaç adet" placeholder="Adet/gün" value={d.cigarettesPerDay ?? ''} onChange={(e) => set('cigarettesPerDay', e.target.value ? Number(e.target.value) : null)} />
              )}
            </div>
            <div className="row">
              <span className="muted habit">Alkol</span>
              <Seg map={HABIT_LEVELS} value={d.alcohol} onChange={(v) => set('alcohol', v)} label="Alkol" />
            </div>
          </Section>
          <Section title="Not">
            <Text id="af-note" label="Hekime not" value={d.notes} onChange={(v) => set('notes', v)} area />
          </Section>

          <div className={`an-preview ${preview.length ? 'hot' : ''}`} aria-live="polite">
            <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" />
            {preview.length ? <span>Kaydedince uyarı bandında görünecek: <strong>{preview.join(' · ')}</strong></span> : <span>Kritik uyarı yok.</span>}
          </div>

          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Yeni sürüm olarak kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="na-section">
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

function Text({ id, label, value, onChange, area }: { id: string; label: string; value: string; onChange(v: string): void; area?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {area ? <textarea id={id} rows={2} value={value} onChange={(e) => onChange(e.target.value)} /> : <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}
