import { Select } from './ui';
import {
  isMinor,
  SIGNER_RELATIONS,
  type ConsentStatus,
  type ConsentTemplate,
  type PatientConsentView,
  type PatientDetail,
  type PlanSummary,
  type PlanView,
  type SignerRelation,
} from '@dentclub/shared';
import { AlertTriangle, Eraser, FileCheck2, FileText, PenLine, Printer, X } from 'lucide-react';
import { type FormEvent, type PointerEvent, forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { shortDay } from '../format';
import { useSession } from '../session';
import { Portal } from './Portal';
import '../pages/patients.css';
import './consents.css';

const errText = (e: unknown) => (e instanceof ApiError ? e.fields[0]?.message ?? e.message : 'İşlem tamamlanamadı.');
const stamp = (iso: string) => new Date(iso).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' });

// ── İmza alanı (tablet / parmak / kalem) ────────────────────────────

export interface PadHandle { dataUrl(): string; clear(): void }
export const SignaturePad = forwardRef<PadHandle, { onChange(signed: boolean): void; label: string }>(function SignaturePad({ onChange, label }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  useEffect(() => {
    const c = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext('2d')!;
    ctx.scale(ratio, ratio);
    Object.assign(ctx, { lineWidth: 2.2, lineCap: 'round', lineJoin: 'round', strokeStyle: '#2E2830' });
  }, []);
  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    onChange(false);
  };
  useImperativeHandle(ref, () => ({ dataUrl: () => canvas.current!.toDataURL('image/png'), clear }));
  return (
    <div className="sig">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="muted">{label}</span>
        <button type="button" className="btn small" onClick={clear}><Eraser size={14} strokeWidth={1.5} />Temizle</button>
      </div>
      <canvas
        ref={canvas}
        className="sig-pad paper"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const ctx = e.currentTarget.getContext('2d')!;
          ctx.beginPath();
          ctx.moveTo(...pos(e));
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = e.currentTarget.getContext('2d')!;
          ctx.lineTo(...pos(e));
          ctx.stroke();
          onChange(true);
        }}
        onPointerUp={() => (drawing.current = false)}
        onPointerLeave={() => (drawing.current = false)}
        aria-label="İmza alanı"
        role="img"
      />
    </div>
  );
});

// ── Hasta kartı > Onamlar ─────────────────────────────────────────

export function ConsentsTab({ patient, onToast }: { patient: PatientDetail; onToast(t: string): void }) {
  const { can } = useSession();
  const [list, setList] = useState<PatientConsentView[] | null>(null);
  const [status, setStatus] = useState<ConsentStatus | null>(null);
  const [templates, setTemplates] = useState<ConsentTemplate[]>([]);
  const [signing, setSigning] = useState<{ templateId: string; planItemIds: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api.consents(patient.id).then(setList, (e) => setError(e.message));
    api.consentStatus(patient.id).then(setStatus, () => {});
  };
  useEffect(() => {
    load();
    api.consentTemplates().then(setTemplates, () => {});
  }, [patient.id]);

  const general = templates.find((t) => t.kind === 'GENEL');
  /** Eksik kalemler şablona göre gruplanır: her şablon için tek imza. */
  const groups = Object.values(
    (status?.missing ?? []).reduce<Record<string, { templateId: string; title: string; items: ConsentStatus['missing'] }>>((acc, m) => {
      if (!m.templateId) return acc;
      (acc[m.templateId] ??= { templateId: m.templateId, title: m.templateTitle ?? '', items: [] }).items.push(m);
      return acc;
    }, {}),
  );

  return (
    <div className="consents">
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="card-head">
        <div>
          <h2>Onamlar</h2>
          <span className="muted">İmza anındaki metin, imza ve zaman damgasıyla süresiz saklanır; değiştirilemez, silinemez.</span>
        </div>
        {can('onam:yaz') && templates.length > 0 && (
          <button className="btn primary small" onClick={() => setSigning({ templateId: '', planItemIds: [] })}><PenLine size={14} strokeWidth={1.5} />Onam al</button>
        )}
      </div>

      {status && (!status.general || groups.length > 0) && (
        <div className="glass card consent-todo">
          <h3><AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" /> Eksik onamlar</h3>
          <ul>
            {!status.general && general && (
              <li>
                <span><strong>{general.title}</strong><small className="muted block">Her hastadan bir kez alınır.</small></span>
                {can('onam:yaz') && <button className="btn small" onClick={() => setSigning({ templateId: general.id, planItemIds: [] })}>İmzalat</button>}
              </li>
            )}
            {groups.map((g) => (
              <li key={g.templateId}>
                <span><strong>{g.title}</strong><small className="muted block">{g.items.map((i) => `${i.tooth ?? ''} ${i.name}`.trim()).join(' · ')} — onaylı planda</small></span>
                {can('onam:yaz') && <button className="btn small" onClick={() => setSigning({ templateId: g.templateId, planItemIds: g.items.map((i) => i.planItemId) })}>İmzalat</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {status && status.general && !groups.length && list && list.length > 0 && (
        <p className="ok-line"><FileCheck2 size={16} strokeWidth={1.5} aria-hidden="true" /> Onaylı planlar için gerekli tüm onamlar alınmış.</p>
      )}

      <ul className="consent-list">
        {list?.map((c) => (
          <li key={c.id} className="glass">
            <FileText size={20} strokeWidth={1.25} aria-hidden="true" />
            <div>
              <strong>{c.title}</strong> <span className="muted small">sürüm {c.templateVersion}</span>
              <small className="muted block">
                {stamp(c.signedAt)} · {c.signerName}{c.signerRelation !== 'HASTA' ? ` (${SIGNER_RELATIONS[c.signerRelation]})` : ''} · Alan: {c.takenBy}
              </small>
              {c.items.length > 0 && <small className="muted block">Kalemler: {c.items.map((i) => `${i.tooth ?? ''} ${i.name}`.trim()).join(', ')}</small>}
            </div>
            <div className="row">
              {c.aftercare && <button className="btn small plain" onClick={() => printAftercare(patient, c)}>Bilgilendirme</button>}
              <button className="btn small" onClick={() => api.consentSignature(c.id).then((s) => printConsent(patient, c, s.signature), (e) => setError(errText(e)))}><Printer size={14} strokeWidth={1.5} />PDF / Yazdır</button>
            </div>
          </li>
        ))}
      </ul>
      {list && !list.length && <p className="muted">Henüz imzalı onam yok.</p>}

      {signing && (
        <SignDialog
          patient={patient}
          templates={templates}
          initial={signing}
          onClose={() => setSigning(null)}
          onSaved={(c) => {
            setSigning(null);
            onToast(`${c.title} imzalandı.`);
            load();
          }}
        />
      )}
    </div>
  );
}

/** Onaylı planlardaki (seçilen seçenek) kalemler: işlem onamına bağlanabilir. */
async function approvedItems(patientId: string) {
  const plans: PlanSummary[] = await api.patientPlans(patientId);
  const full: PlanView[] = await Promise.all(plans.filter((p) => p.status === 'ONAYLANDI').map((p) => api.plan(p.id)));
  return full.flatMap((p) => (p.options.find((o) => o.id === p.chosenOptionId)?.items ?? []).map((i) => ({ ...i, plan: p.title })));
}

function SignDialog({ patient, templates, initial, onClose, onSaved }: { patient: PatientDetail; templates: ConsentTemplate[]; initial: { templateId: string; planItemIds: string[] }; onClose(): void; onSaved(c: PatientConsentView): void }) {
  const minor = isMinor(patient.birthDate);
  const pad = useRef<PadHandle>(null);
  const [templateId, setTemplateId] = useState(initial.templateId);
  const [itemIds, setItemIds] = useState<string[]>(initial.planItemIds);
  const [items, setItems] = useState<Awaited<ReturnType<typeof approvedItems>>>([]);
  const [relation, setRelation] = useState<SignerRelation>(minor ? 'VELI' : 'HASTA');
  const [name, setName] = useState(minor ? patient.guardianName ?? '' : `${patient.firstName} ${patient.lastName}`);
  const [read, setRead] = useState(false);
  const [signed, setSigned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = templates.find((x) => x.id === templateId);

  useEffect(() => {
    approvedItems(patient.id).then(setItems, () => {});
  }, [patient.id]);
  // Şablon seçilince ona bağlı işlemler otomatik işaretlenir
  useEffect(() => {
    if (!t || initial.planItemIds.length) return;
    setItemIds(t.kind === 'ISLEM' ? items.filter((i) => i.priceItemId && t.priceItemIds.includes(i.priceItemId)).map((i) => i.id) : []);
  }, [templateId, items]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!t) return setError('Onam şablonu seçin.');
    if (t.kind === 'ISLEM' && !itemIds.length) return setError('İşlem onamını en az bir tedavi kalemine bağlayın.');
    if (!read) return setError('İmzalayan metni okuduğunu onaylamalı.');
    if (!signed) return setError('İmza alınmadı.');
    setBusy(true);
    try {
      onSaved(await api.signConsent(patient.id, { templateId: t.id, planItemIds: itemIds, signerName: name, signerRelation: relation, signature: pad.current!.dataUrl() }));
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  }

  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog sheet-panel" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="sg-title">
          <header>
            <h2 id="sg-title">Onam al</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="field">
            <label htmlFor="sg-t">Onam</label>
            <Select id="sg-t" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setRead(false); }}>
              <option value="">Seçin</option>
              {templates.map((x) => <option key={x.id} value={x.id}>{x.title}{x.kind === 'GENEL' ? ' (genel)' : ''}</option>)}
            </Select>
          </div>
          {t?.kind === 'ISLEM' && (
            <fieldset className="field">
              <legend>Bağlı tedavi kalemleri</legend>
              {!items.length && <p className="muted small">Onaylı planda kalem yok. Önce tedavi planını onaylatın.</p>}
              <div className="consent-items">
                {items.map((i) => (
                  <label key={i.id} className="check inline">
                    <input type="checkbox" checked={itemIds.includes(i.id)} onChange={(e) => setItemIds((s) => (e.target.checked ? [...s, i.id] : s.filter((x) => x !== i.id)))} />
                    <span>{i.tooth ? `${i.tooth} · ` : ''}{i.name} <small className="muted">({i.plan})</small></span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {t && (
            <>
              <div className="consent-text" tabIndex={0} aria-label="Onam metni">
                {t.body.split('\n').map((p, i) => (p ? <p key={i}>{p}</p> : null))}
              </div>
              <div className="grid2 tight">
                <div className="field">
                  <label htmlFor="sg-rel">İmzalayan</label>
                  <Select id="sg-rel" value={relation} onChange={(e) => setRelation(e.target.value as SignerRelation)}>
                    {(Object.keys(SIGNER_RELATIONS) as SignerRelation[]).map((r) => (
                      <option key={r} value={r} disabled={minor && r === 'HASTA'}>{SIGNER_RELATIONS[r]}</option>
                    ))}
                  </Select>
                  {minor && <small className="muted">Hasta 18 yaşından küçük: veli ya da vasi imzalar.</small>}
                </div>
                <div className="field">
                  <label htmlFor="sg-name">Ad soyad</label>
                  <input id="sg-name" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
              </div>
              <label className="check inline">
                <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />
                <span>Metni okudum, anladım; sorularım yanıtlandı.</span>
              </label>
              <SignaturePad ref={pad} onChange={setSigned} label={`${SIGNER_RELATIONS[relation]} burada imzalar`} />
              <p className="muted small">Kayıt anındaki tarih ve saat zaman damgası olarak eklenir.</p>
            </>
          )}
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy || !t}>{busy ? 'Kaydediliyor…' : 'İmzayı kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}

/** Onaylı plan detayında: onamı eksik kalemler (işlem başlamadan önce uyarı). */
export function ConsentWarning({ patientId }: { patientId: string }) {
  const [s, setS] = useState<ConsentStatus | null>(null);
  useEffect(() => {
    api.consentStatus(patientId).then(setS, () => {});
  }, [patientId]);
  if (!s || (s.general && !s.missing.length)) return null;
  const parts = [!s.general && 'genel onam', ...s.missing.map((m) => `${m.tooth ?? ''} ${m.name}`.trim())].filter(Boolean);
  return (
    <div className="note-line warn-note" role="status">
      <AlertTriangle size={15} strokeWidth={1.5} aria-hidden="true" /> Onam eksik: {parts.join(', ')}. İşleme başlamadan Onamlar sekmesinden imzalatın.
    </div>
  );
}

// ── Yazdırma / PDF ───────────────────────────────────────────────

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const paras = (s: string) => s.split('\n').filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
const STYLE = 'body{font:14px/1.6 system-ui,sans-serif;color:#362F37;margin:40px;max-width:720px}h1{font-size:20px;margin:0 0 4px}.meta{color:#7D7079;font-size:12.5px}.sig{margin-top:32px;display:flex;gap:32px;align-items:flex-end}.sig img{height:110px;border-bottom:1px solid #362F37}.sig div{font-size:12px}small{color:#7D7079}';
function openPrint(title: string, html: string) {
  const w = window.open('', '_blank', 'width=820,height=1000');
  if (!w) return;
  w.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head><body>${html}<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}
function printConsent(p: PatientDetail, c: PatientConsentView, signature: string) {
  openPrint(`${c.title} — ${p.firstName} ${p.lastName}`, `
<h1>DentClub · ${esc(c.title)}</h1>
<p class="meta">Hasta: ${esc(`${p.firstName} ${p.lastName}`)} · Şablon sürümü ${c.templateVersion} · Belge no ${c.id.slice(0, 8)}</p>
${c.items.length ? `<p><strong>Tedavi kalemleri:</strong> ${esc(c.items.map((i) => `${i.tooth ?? ''} ${i.name}`.trim()).join(', '))}</p>` : ''}
${paras(c.body)}
<div class="sig"><img src="${signature}" alt="İmza"><div><strong>${esc(c.signerName)}</strong> (${SIGNER_RELATIONS[c.signerRelation]})<br>İmza zamanı: ${esc(stamp(c.signedAt))}<br>Onamı alan: ${esc(c.takenBy)}</div></div>`);
}
function printAftercare(p: PatientDetail, c: PatientConsentView) {
  openPrint(`Bilgilendirme — ${p.firstName} ${p.lastName}`, `
<h1>DentClub · İşlem sonrası bilgilendirme</h1>
<p class="meta">${esc(`${p.firstName} ${p.lastName}`)} · ${esc(c.title.replace(/ onamı$/i, ''))} · ${shortDay(c.signedAt)}</p>
${paras(c.aftercare ?? '')}
<p><small>Sorunuz olursa kliniğimizi arayın.</small></p>`);
}
