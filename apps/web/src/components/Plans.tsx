import { Select } from './ui';
import { Portal } from './Portal';
import {
  formatTRY,
  PLAN_STATUS_LABELS,
  REJECT_REASONS,
  TOOTH_STATUSES,
  type DiscountType,
  type PlanInput,
  type PlanStatus,
  type PlanSummary,
  type PlanView,
  type PriceItem,
  type RejectReason,
  type ToothStatus,
} from '@dentclub/shared';
import { Check, ClipboardList, Copy, History, Pencil, Plus, Printer, Send, Trash2, X } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import { ConsentWarning } from './Consents';
import { shortDay } from '../format';
import { useSession } from '../session';
import './plans.css';

const tone: Record<PlanStatus, string> = { TASLAK: '', TEKLIF: 'wait', ONAYLANDI: 'ok', REDDEDILDI: 'warn', REVIZE: '' };
export const PlanBadge = ({ s }: { s: PlanStatus }) => <span className={`badge tiny ${tone[s]}`}>{PLAN_STATUS_LABELS[s]}</span>;
const errText = (e: unknown) => (e instanceof ApiError ? e.fields[0]?.message ?? e.message : 'İşlem tamamlanamadı.');

/** Hasta kartı > Tedavi planı sekmesi: planlar, seçenekler, teklif/onay/ret, sürümler. */
export function PlansTab({ patientId, onToast }: { patientId: string; onToast(t: string): void }) {
  const { can } = useSession();
  const [list, setList] = useState<PlanSummary[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanView | null>(null);
  const [editing, setEditing] = useState<PlanView | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = (select?: string) =>
    api.patientPlans(patientId).then((l) => {
      setList(l);
      const pick = select ?? openId ?? l.find((x) => x.status !== 'REVIZE')?.id ?? null;
      setOpenId(pick);
    }, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, [patientId]);
  useEffect(() => {
    if (!openId) return setPlan(null);
    api.plan(openId).then(setPlan, (e) => setError(e.message));
  }, [openId]);

  const saved = (p: PlanView, msg: string) => {
    setEditing(null);
    setPlan(p);
    onToast(msg);
    load(p.id);
  };
  const current = list?.filter((x) => x.status !== 'REVIZE') ?? [];

  return (
    <div className="plans">
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="card-head">
        <div>
          <h2>Tedavi planları</h2>
          <span className="muted">Seçenekler, teklif ve hastanın kararı. Fiyatlar listeden kopyalanır; onaydan sonra değişiklik yeni sürüm açar.</span>
        </div>
        {can('plan:yaz') && <button className="btn primary small" onClick={() => setEditing('new')}><Plus size={14} strokeWidth={1.5} />Yeni plan</button>}
      </div>

      {list && !current.length && (
        <div className="glass card empty-plan">
          <ClipboardList size={28} strokeWidth={1.25} aria-hidden="true" />
          <p className="muted">Bu hasta için henüz plan yok.{can('plan:yaz') && ' Şemadaki planlı işlemlerden hızlıca oluşturabilirsiniz.'}</p>
        </div>
      )}

      {current.length > 0 && (
        <div className="plan-pills" role="tablist" aria-label="Planlar">
          {current.map((x) => (
            <button key={x.id} role="tab" aria-selected={openId === x.id || plan?.versions.some((v) => v.id === openId && x.id === plan.id)} onClick={() => setOpenId(x.id)}>
              <strong>{x.title}</strong>
              <span className="muted small">{shortDay(x.updatedAt)} · {x.optionCount > 1 ? `${x.optionCount} seçenek` : formatTRY(x.totalKurus)}</span>
              <PlanBadge s={x.status} />
            </button>
          ))}
        </div>
      )}

      {plan && <PlanDetail plan={plan} onOpen={setOpenId} onEdit={() => setEditing(plan)} onChanged={(p, m) => saved(p, m)} />}

      {editing && (
        <PlanEditor
          patientId={patientId}
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(p) => saved(p, p.version > (editing === 'new' ? 0 : editing.version) && editing !== 'new' ? `Yeni sürüm (v${p.version}) açıldı; hastanın yeniden onayı gerekiyor.` : 'Plan kaydedildi.')}
        />
      )}
    </div>
  );
}

function PlanDetail({ plan, onOpen, onEdit, onChanged }: { plan: PlanView; onOpen(id: string): void; onEdit(): void; onChanged(p: PlanView, msg: string): void }) {
  const { can } = useSession();
  const [deciding, setDeciding] = useState<'onay' | 'ret' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const old = plan.status === 'REVIZE';
  const latest = plan.versions[0];
  const open = plan.status === 'TASLAK' || plan.status === 'TEKLIF';

  async function offer() {
    setBusy(true);
    try {
      onChanged(await api.offerPlan(plan.id), 'Plan teklif olarak işaretlendi.');
    } catch (e) {
      setError(errText(e));
    }
    setBusy(false);
  }

  return (
    <article className="glass card plan-detail">
      <header className="plan-head">
        <div>
          <div className="row">
            <h3>{plan.title}</h3>
            <PlanBadge s={plan.status} />
            {plan.version > 1 && <span className="badge tiny">v{plan.version}</span>}
          </div>
          <p className="muted small">
            {plan.doctor.name} · {shortDay(plan.createdAt)}
            {plan.decidedAt && ` · ${plan.status === 'ONAYLANDI' ? 'Onay' : 'Ret'}: ${shortDay(plan.decidedAt)}, ${plan.decidedBy}`}
          </p>
        </div>
        <div className="row">
          <button className="btn small" onClick={() => printPlan(plan, can('fiyat:oku'))}><Printer size={14} strokeWidth={1.5} />Yazdır</button>
          {can('plan:yaz') && !old && <button className="btn small" onClick={onEdit}><Pencil size={14} strokeWidth={1.5} />{open ? 'Düzenle' : 'Revize et'}</button>}
          {can('plan:yaz') && plan.status === 'TASLAK' && <button className="btn small" disabled={busy} onClick={offer}><Send size={14} strokeWidth={1.5} />Teklif verildi</button>}
          {can('plan:yaz') && open && <button className="btn small" onClick={() => setDeciding('ret')}><X size={14} strokeWidth={1.5} />Reddetti</button>}
          {can('plan:yaz') && open && <button className="btn primary small" onClick={() => setDeciding('onay')}><Check size={14} strokeWidth={1.5} />Onayladı</button>}
        </div>
      </header>

      {error && <div className="alert" role="alert">{error}</div>}
      {old && (
        <div className="note-line">
          Bu, planın eski bir sürümü (v{plan.version}). <button className="link" onClick={() => onOpen(latest.id)}>Güncel sürümü aç (v{latest.version})</button>
        </div>
      )}
      {plan.status === 'ONAYLANDI' && <ConsentWarning patientId={plan.patient.id} />}
      {plan.status === 'REDDEDILDI' && (
        <div className="note-line">
          Ret nedeni: <strong>{plan.rejectReason ? REJECT_REASONS[plan.rejectReason] : '—'}</strong>
          {plan.rejectNote && ` — ${plan.rejectNote}`}
          {plan.rejectReason === 'FIYAT' && <span className="muted"> · Kampanya listesinde</span>}
        </div>
      )}

      <div className={`plan-options n${plan.options.length}`}>
        {plan.options.map((o) => (
          <OptionCard key={o.id} option={o} plan={plan} chosen={plan.chosenOptionId === o.id} />
        ))}
      </div>

      {plan.versions.length > 1 && (
        <div className="plan-versions">
          <span className="muted small"><History size={13} strokeWidth={1.5} aria-hidden="true" /> Sürümler</span>
          {plan.versions.map((v) => (
            <button key={v.id} className={`ver ${v.id === plan.id ? "on" : ""}`} onClick={() => onOpen(v.id)}>
              v{v.version} · {PLAN_STATUS_LABELS[v.status]} · {shortDay(v.createdAt)}
            </button>
          ))}
        </div>
      )}

      {deciding === 'onay' && <ApproveDialog plan={plan} onClose={() => setDeciding(null)} onDone={(p) => { setDeciding(null); onChanged(p, 'Hastanın onayı kaydedildi.'); }} />}
      {deciding === 'ret' && <RejectDialog plan={plan} onClose={() => setDeciding(null)} onDone={(p) => { setDeciding(null); onChanged(p, p.rejectReason === 'FIYAT' ? 'Ret kaydedildi; hasta kampanya listesine eklendi.' : 'Ret kaydedildi.'); }} />}
    </article>
  );
}

function OptionCard({ option: o, plan, chosen }: { option: PlanView['options'][number]; plan: PlanView; chosen: boolean }) {
  const { can } = useSession();
  const price = can('fiyat:oku');
  const stages = [...new Set(o.items.map((i) => i.stage))];
  const sessions = o.items.reduce((n, i) => n + i.sessions, 0);
  return (
    <section className={`plan-option ${chosen ? 'chosen' : ''}`}>
      <header>
        <span className="opt-label">{o.label}</span>
        <strong>{o.title}</strong>
        {chosen && <span className="badge tiny ok"><Check size={12} strokeWidth={2} />Hastanın seçimi</span>}
      </header>
      {stages.map((st) => (
        <div key={st} className="plan-stage">
          {stages.length > 1 && <span className="muted small">{st}. aşama</span>}
          <ul>
            {o.items.filter((i) => i.stage === st).map((i) => (
              <li key={i.id}>
                <span className="tooth-no">{i.tooth ?? '—'}</span>
                <span>
                  {i.name}{i.qty > 1 && ` × ${i.qty}`}
                  <small className="muted block">{i.sessions} seans{i.note ? ` · ${i.note}` : ''}</small>
                </span>
                {price && <span className="num">{formatTRY(i.unitKurus * i.qty)}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <footer>
        <span className="muted small">{o.items.length} kalem · ~{sessions} seans</span>
        {price && (
          <div className="totals">
            {o.discountKurus > 0 && (
              <>
                <span className="muted small">Ara toplam {formatTRY(o.subtotalKurus)}</span>
                <span className="muted small">İndirim −{formatTRY(o.discountKurus)}{plan.discountNote ? ` (${plan.discountNote})` : ''}</span>
              </>
            )}
            <strong className="num">{formatTRY(o.totalKurus)}</strong>
          </div>
        )}
      </footer>
    </section>
  );
}

function ApproveDialog({ plan, onClose, onDone }: { plan: PlanView; onClose(): void; onDone(p: PlanView): void }) {
  const [opt, setOpt] = useState(plan.options.length === 1 ? plan.options[0].id : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!opt) return setError('Hastanın seçtiği seçeneği işaretleyin.');
    setBusy(true);
    try {
      onDone(await api.approvePlan(plan.id, opt));
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  }
  return (
    <Dialog title="Hasta onayı" onClose={onClose} onSubmit={submit}>
      {error && <div className="alert" role="alert">{error}</div>}
      <p className="muted">Hastanın kabul ettiği seçeneği işaretleyin. Onaydan sonra plan değişirse yeni sürüm açılır ve yeniden onay gerekir.</p>
      <div className="choice-list">
        {plan.options.map((o) => (
          <label key={o.id} className={`choice ${opt === o.id ? 'on' : ''}`}>
            <input type="radio" name="opt" checked={opt === o.id} onChange={() => setOpt(o.id)} />
            <span className="opt-label">{o.label}</span>
            <span>{o.title}</span>
            <strong className="num">{formatTRY(o.totalKurus)}</strong>
          </label>
        ))}
      </div>
      <footer className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Onayı kaydet'}</button>
      </footer>
    </Dialog>
  );
}

function RejectDialog({ plan, onClose, onDone }: { plan: PlanView; onClose(): void; onDone(p: PlanView): void }) {
  const [reason, setReason] = useState<RejectReason | ''>('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason) return setError('Ret nedeni seçilmeli.');
    setBusy(true);
    try {
      onDone(await api.rejectPlan(plan.id, reason, note));
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  }
  return (
    <Dialog title="Hasta reddetti" onClose={onClose} onSubmit={submit}>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="seg wrap" role="group" aria-label="Ret nedeni">
        {(Object.keys(REJECT_REASONS) as RejectReason[]).map((r) => (
          <button type="button" key={r} aria-pressed={reason === r} onClick={() => setReason(r)}>{REJECT_REASONS[r]}</button>
        ))}
      </div>
      {reason === 'FIYAT' && <p className="muted small">Fiyat nedeniyle reddeden hastalar Tedavi Planları &gt; Kampanya listesi'nde toplanır.</p>}
      <div className="field">
        <label htmlFor="rj-note">Not (isteğe bağlı)</label>
        <textarea id="rj-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ör. kampanya olursa aranmak istiyor" />
      </div>
      <footer className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Reddi kaydet'}</button>
      </footer>
    </Dialog>
  );
}

function Dialog({ title, wide, onClose, onSubmit, children }: { title: string; wide?: boolean; onClose(): void; onSubmit(e: FormEvent): void; children: React.ReactNode }) {
  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className={`dialog ${wide ? 'plan-editor' : 'narrow'}`} onSubmit={onSubmit} role="dialog" aria-modal="true" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {children}
        </form>
      </div>
    </Portal>
  );
}

// ── Plan düzenleyici ──────────────────────────────────────────────────

interface Row { key: string; tooth: string; priceItemId: string; qty: number; stage: number; sessions: number; note: string; unit: number | null }
interface Opt { label: string; title: string; rows: Row[] }
const rowKey = () => Math.random().toString(36).slice(2);
const LABELS = ['A', 'B', 'C', 'D'];

/** Şemadaki plan durumunu fiyat listesindeki işleme eşler (ad üzerinden; eşleşmezse boş bırakılır). */
const STATUS_HINT: Partial<Record<ToothStatus, string[]>> = {
  DOLGU: ['dolgu'], KANAL: ['kanal'], KRON: ['kron'], IMPLANT: ['implant'], CEKIM: ['çekim'], TASI: ['taşı', 'temizli'], KOPRU: ['köprü', 'kron'], CURUK: ['dolgu'],
};
function matchPrice(list: PriceItem[], s: ToothStatus): PriceItem | undefined {
  const hints = STATUS_HINT[s] ?? [];
  return list.find((p) => hints.some((h) => p.name.toLocaleLowerCase('tr').includes(h)));
}

function PlanEditor({ patientId, initial, onClose, onSaved }: { patientId: string; initial: PlanView | null; onClose(): void; onSaved(p: PlanView): void }) {
  const { can } = useSession();
  const canPrice = can('plan:indirim');
  const [prices, setPrices] = useState<PriceItem[]>([]);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [opts, setOpts] = useState<Opt[]>(
    initial
      ? initial.options.map((o) => ({ label: o.label, title: o.title, rows: o.items.map((i) => ({ key: rowKey(), tooth: i.tooth ? String(i.tooth) : '', priceItemId: i.priceItemId ?? '', qty: i.qty, stage: i.stage, sessions: i.sessions, note: i.note ?? '', unit: i.unitKurus })) }))
      : [{ label: 'A', title: '', rows: [] }],
  );
  const [active, setActive] = useState(0);
  const [dType, setDType] = useState<DiscountType>(initial?.discountType ?? 'YOK');
  const [dValue, setDValue] = useState(initial ? (initial.discountType === 'TUTAR' ? initial.discountValue / 100 : initial.discountValue) : 0);
  const [dNote, setDNote] = useState(initial?.discountNote ?? '');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.priceList().then(setPrices, (e) => setError(e.message));
  }, []);
  const byId = useMemo(() => new Map(prices.map((p) => [p.id, p])), [prices]);
  const cats = useMemo(() => [...new Set(prices.map((p) => p.category))], [prices]);
  const o = opts[active];

  const setRows = (f: (r: Row[]) => Row[]) => setOpts((all) => all.map((x, i) => (i === active ? { ...x, rows: f(x.rows) } : x)));
  const patch = (key: string, v: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...v } : r)));
  const unitOf = (r: Row) => r.unit ?? byId.get(r.priceItemId)?.priceKurus ?? 0;
  const lineOf = (r: Row) => unitOf(r) * (byId.get(r.priceItemId)?.perTooth ? 1 : r.qty);
  const subtotal = (op: Opt) => op.rows.reduce((n, r) => n + lineOf(r), 0);
  const discountK = dType === 'TUTAR' ? Math.round(dValue * 100) : dValue;
  const discountOfOpt = (op: Opt) => {
    const s = subtotal(op);
    return dType === 'TUTAR' ? Math.min(s, discountK) : dType === 'YUZDE' ? Math.round((s * Math.min(100, discountK)) / 100) : 0;
  };

  async function fromChart() {
    try {
      const chart = await api.chart(patientId);
      const planned = chart.records.filter((r) => r.kind === 'PLAN' && !r.closedAt);
      const existing = new Set(o.rows.map((r) => `${r.tooth}:${r.priceItemId}`));
      const add: Row[] = [];
      const miss: string[] = [];
      for (const r of planned) {
        const p = matchPrice(prices, r.status);
        if (!p) {
          miss.push(`${r.tooth} ${TOOTH_STATUSES[r.status]}`);
          continue;
        }
        if (existing.has(`${r.tooth}:${p.id}`)) continue;
        add.push({ key: rowKey(), tooth: String(r.tooth), priceItemId: p.id, qty: 1, stage: r.status === 'KRON' || r.status === 'KOPRU' ? 2 : 1, sessions: 1, note: r.note ?? '', unit: null });
      }
      setRows((rs) => [...rs, ...add]);
      if (!title && add.length) setTitle(`${[...new Set(add.map((a) => a.tooth))].join(', ')} numaralı dişler`);
      setInfo(
        !planned.length ? 'Şemada açık plan kaydı yok.'
        : `${add.length} kalem eklendi.${miss.length ? ` Listede karşılığı bulunamayanlar: ${miss.join(', ')} — elle ekleyin.` : ''}`,
      );
    } catch (e) {
      setError(errText(e));
    }
  }

  function addOption(copy: boolean) {
    const label = LABELS.find((l) => !opts.some((x) => x.label === l));
    if (!label) return;
    setOpts((all) => [...all, { label, title: copy ? `${o.title} (alternatif)` : 'Alternatif', rows: copy ? o.rows.map((r) => ({ ...r, key: rowKey() })) : [] }]);
    setActive(opts.length);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const input: PlanInput = {
      title,
      options: opts.map((x) => ({
        label: x.label,
        title: x.title.trim() || 'Önerilen tedavi',
        items: x.rows.map((r) => ({
          tooth: r.tooth ? Number(r.tooth) : null, priceItemId: r.priceItemId, qty: r.qty, stage: r.stage, sessions: r.sessions, note: r.note || null,
          ...(canPrice && r.unit !== null ? { unitKurus: r.unit } : {}),
        })),
      })),
      discountType: dType,
      discountValue: dType === 'YOK' ? 0 : discountK,
      discountNote: dNote || null,
    };
    const bad = opts.findIndex((x) => x.rows.some((r) => !r.priceItemId || (byId.get(r.priceItemId)?.perTooth && !r.tooth)));
    if (bad >= 0) {
      setActive(bad);
      return setError('Her kalemde işlem seçin; dişe bağlı işlemlerde diş numarasını girin.');
    }
    setBusy(true);
    try {
      onSaved(initial ? await api.updatePlan(initial.id, input) : await api.createPlan(patientId, input));
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  }

  return (
    <Dialog title={initial ? (initial.status === 'TASLAK' || initial.status === 'TEKLIF' ? 'Planı düzenle' : 'Planı revize et') : 'Yeni tedavi planı'} wide onClose={onClose} onSubmit={submit}>
      {initial && (initial.status === 'ONAYLANDI' || initial.status === 'REDDEDILDI') && (
        <div className="note-line">Kaydedince v{initial.version + 1} açılır, mevcut sürüm arşivde kalır ve hastanın yeniden onayı gerekir.</div>
      )}
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="field">
        <label htmlFor="pl-title">Plan başlığı</label>
        <input id="pl-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ör. 36 kanal + kron" />
      </div>

      <div className="opt-tabs">
        <div className="seg" role="tablist" aria-label="Seçenekler">
          {opts.map((x, i) => (
            <button type="button" key={x.label} aria-pressed={i === active} onClick={() => setActive(i)}>
              {x.label} · {formatTRY(subtotal(x) - discountOfOpt(x))}
            </button>
          ))}
        </div>
        {opts.length < 4 && (
          <>
            <button type="button" className="btn small" onClick={() => addOption(true)}><Copy size={14} strokeWidth={1.5} />Seçeneği kopyala</button>
            <button type="button" className="btn small plain" onClick={() => addOption(false)}><Plus size={14} strokeWidth={1.5} />Boş seçenek</button>
          </>
        )}
      </div>

      <div className="opt-edit">
        <div className="row">
          <div className="field grow">
            <label htmlFor="pl-otitle">Seçenek {o.label} adı</label>
            <input id="pl-otitle" value={o.title} placeholder="Önerilen tedavi" onChange={(e) => setOpts((all) => all.map((x, i) => (i === active ? { ...x, title: e.target.value } : x)))} />
          </div>
          {opts.length > 1 && (
            <button type="button" className="btn small plain" onClick={() => { setOpts((all) => all.filter((_, i) => i !== active).map((x, i) => ({ ...x, label: LABELS[i] }))); setActive(0); }}>
              <Trash2 size={14} strokeWidth={1.5} />Seçeneği sil
            </button>
          )}
        </div>

        <div className="table-wrap">
          <table className="plan-rows">
            <thead>
              <tr><th>Diş</th><th>İşlem</th><th>Adet</th><th>Aşama</th><th>Seans</th><th>Birim</th><th>Tutar</th><th /></tr>
            </thead>
            <tbody>
              {o.rows.map((r) => {
                const p = byId.get(r.priceItemId);
                return (
                  <tr key={r.key}>
                    <td><input className="mini" inputMode="numeric" aria-label="Diş (FDI)" value={r.tooth} placeholder={p?.perTooth ? '36' : '—'} onChange={(e) => patch(r.key, { tooth: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></td>
                    <td>
                      <Select aria-label="İşlem" value={r.priceItemId} onChange={(e) => patch(r.key, { priceItemId: e.target.value, unit: null })}>
                        <option value="">İşlem seçin</option>
                        {cats.map((c) => (
                          <optgroup key={c} label={c}>
                            {prices.filter((x) => x.category === c).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                          </optgroup>
                        ))}
                        {r.priceItemId && !p && <option value={r.priceItemId}>(listeden kaldırılmış işlem)</option>}
                      </Select>
                    </td>
                    <td><input className="mini" type="number" min={1} max={32} aria-label="Adet" disabled={p?.perTooth} value={p?.perTooth ? 1 : r.qty} onChange={(e) => patch(r.key, { qty: Math.max(1, Number(e.target.value) || 1) })} /></td>
                    <td><input className="mini" type="number" min={1} max={9} aria-label="Aşama" value={r.stage} onChange={(e) => patch(r.key, { stage: Math.max(1, Number(e.target.value) || 1) })} /></td>
                    <td><input className="mini" type="number" min={1} max={20} aria-label="Seans" value={r.sessions} onChange={(e) => patch(r.key, { sessions: Math.max(1, Number(e.target.value) || 1) })} /></td>
                    <td>
                      {canPrice ? (
                        <input className="mini wide" type="number" min={0} step="0.01" aria-label="Birim fiyat (TL)" value={unitOf(r) / 100} onChange={(e) => patch(r.key, { unit: Math.round(Number(e.target.value) * 100) })} />
                      ) : (
                        <span className="num">{formatTRY(unitOf(r))}</span>
                      )}
                    </td>
                    <td className="num">{formatTRY(lineOf(r))}</td>
                    <td><button type="button" className="icon-btn small plain" aria-label="Kalemi sil" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 size={14} strokeWidth={1.5} /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button type="button" className="btn small" onClick={() => setRows((rs) => [...rs, { key: rowKey(), tooth: '', priceItemId: '', qty: 1, stage: 1, sessions: 1, note: '', unit: null }])}><Plus size={14} strokeWidth={1.5} />Kalem ekle</button>
          <button type="button" className="btn small plain" onClick={fromChart}><ClipboardList size={14} strokeWidth={1.5} />Şemadaki planlardan ekle</button>
          {info && <span className="muted small">{info}</span>}
        </div>
        {o.rows.some((r) => r.priceItemId && unitOf(r) === 0) && (
          <p className="note-line small">
            {canPrice
              ? 'Fiyatı 0 ₺ olan kalem var: "Birim" sütununa fiyatı yazın ya da işlemi değiştirin. Kaydettikten sonra da plandaki "Düzenle" ile değiştirebilirsiniz.'
              : 'Fiyatı 0 ₺ olan kalem var: kalem fiyatını yönetici hekim girer (Ayarlar › Fiyat listesi ya da plandaki "Düzenle").'}
          </p>
        )}
      </div>

      <div className="discount">
        <div className="field">
          <label htmlFor="pl-dt">İndirim {!canPrice && <span className="muted">(yalnız yönetici hekim)</span>}</label>
          <Select id="pl-dt" value={dType} disabled={!canPrice} onChange={(e) => setDType(e.target.value as DiscountType)}>
            <option value="YOK">İndirim yok</option>
            <option value="YUZDE">Yüzde (%)</option>
            <option value="TUTAR">Tutar (TL)</option>
          </Select>
        </div>
        {dType !== 'YOK' && (
          <>
            <div className="field">
              <label htmlFor="pl-dv">{dType === 'YUZDE' ? 'Oran (%)' : 'Tutar (TL)'}</label>
              <input id="pl-dv" type="number" min={0} max={dType === 'YUZDE' ? 100 : undefined} disabled={!canPrice} value={dValue} onChange={(e) => setDValue(Math.max(0, Number(e.target.value) || 0))} />
            </div>
            <div className="field grow">
              <label htmlFor="pl-dn">Gerekçe</label>
              <input id="pl-dn" disabled={!canPrice} value={dNote} onChange={(e) => setDNote(e.target.value)} placeholder="Ör. peşin ödeme, aile" />
            </div>
          </>
        )}
        <div className="totals">
          {discountOfOpt(o) > 0 && <span className="muted small">Ara toplam {formatTRY(subtotal(o))} · İndirim −{formatTRY(discountOfOpt(o))}</span>}
          <strong className="num">Seçenek {o.label}: {formatTRY(subtotal(o) - discountOfOpt(o))}</strong>
        </div>
      </div>

      <footer className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      </footer>
    </Dialog>
  );
}

// ── Yazdırma: hastaya verilen tedavi planı ve onay alanı ─────────────

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export function printPlan(plan: PlanView, withPrices: boolean) {
  const opts = plan.chosenOptionId ? plan.options.filter((o) => o.id === plan.chosenOptionId) : plan.options;
  const body = opts
    .map(
      (o) => `<h2>Seçenek ${esc(o.label)} — ${esc(o.title)}</h2>
<table><thead><tr><th>Aşama</th><th>Diş</th><th>İşlem</th><th>Seans</th>${withPrices ? '<th class="r">Tutar</th>' : ''}</tr></thead><tbody>
${o.items.map((i) => `<tr><td>${i.stage}</td><td>${i.tooth ?? '—'}</td><td>${esc(i.name)}${i.qty > 1 ? ` × ${i.qty}` : ''}${i.note ? `<br><small>${esc(i.note)}</small>` : ''}</td><td>${i.sessions}</td>${withPrices ? `<td class="r">${formatTRY(i.unitKurus * i.qty)}</td>` : ''}</tr>`).join('')}
</tbody></table>
${withPrices ? `<p class="r">${o.discountKurus ? `Ara toplam ${formatTRY(o.subtotalKurus)} · İndirim −${formatTRY(o.discountKurus)}<br>` : ''}<strong>Toplam ${formatTRY(o.totalKurus)}</strong></p>` : ''}`,
    )
    .join('');
  const w = window.open('', '_blank', 'width=820,height=1000');
  if (!w) return;
  w.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Tedavi planı — ${esc(plan.patient.name)}</title>
<style>body{font:300 14px/1.5 'Inter Display',Inter,sans-serif;letter-spacing:-0.01em;color:#362F37;margin:40px}h1{font-size:22px;font-weight:400;margin:0}h2{font-size:16px;font-weight:400;margin:28px 0 8px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e8e0da;vertical-align:top}th{font-weight:400;font-size:12px;color:#7D7079}.r{text-align:right}.sig{display:flex;gap:48px;margin-top:56px}.sig div{flex:1;border-top:1px solid #362F37;padding-top:6px;font-size:12px}small{color:#7D7079}</style></head><body>
<h1>DentClub · Tedavi planı</h1>
<p>${esc(plan.patient.name)} · ${esc(plan.doctor.name)} · ${new Date(plan.createdAt).toLocaleDateString('tr-TR')}${plan.version > 1 ? ` · Sürüm ${plan.version}` : ''}<br><strong>${esc(plan.title)}</strong></p>
${body}
<p><small>Plan muayene bulgularına göre hazırlanmıştır; tedavi sırasında değişiklik gerekirse yeni plan sunulur ve onayınız alınır.</small></p>
<div class="sig"><div>Hasta / veli adı, imza, tarih</div><div>Hekim imza</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}
