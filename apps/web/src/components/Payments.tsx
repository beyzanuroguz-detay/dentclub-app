import { useDataVersion } from '../patientRoute';
import { DateInput, Select } from './ui';
import { Fragment } from 'react';
import { PatientName } from './PatientName';
import {
  formatKurus, parseTlToKurus, PAYMENT_METHODS, PAYMENT_PLAN_TYPES, splitInstallments,
  EARNING_RULES, type EarningsView,
  type DueInstallment, type PatientAccount, type PaymentMethod, type PaymentOverview, type PaymentPlanType, type PlanAccount,
} from '@dentclub/shared';
import { AlertTriangle, Ban, BellRing, HandCoins, Plus, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { clinicDate } from '../format';
import { useSession } from '../session';
import { Portal } from './Portal';
import './payments.css';

const tl = formatKurus;
const dt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR');
const ST = { ODENDI: ['ok', 'Ödendi'], KISMI: ['warn', 'Kısmi'], BEKLIYOR: ['muted', 'Bekliyor'], GECIKTI: ['danger', 'Gecikti'] } as const;

/** Hasta başlığındaki ödeme durumu rozeti. */
export function paymentBadge(a: PatientAccount): [string, string] | null {
  if (a.lateKurus > 0) return ['danger', `Gecikmiş ödeme ${tl(a.lateKurus)}`];
  if (a.remainingKurus > 0) return ['warn', `Borç ${tl(a.remainingKurus)}`];
  if (a.remainingKurus < 0) return ['info', `Avans ${tl(-a.remainingKurus)}`];
  if (a.totalKurus > 0) return ['ok', 'Ödemeler tamam'];
  return null;
}

/** Ö-01 Hasta hesabı (hasta kartı > Ödemeler). */
export function AccountTab({ patientId, onToast, onAccount }: { patientId: string; onToast(t: string): void; onAccount?(a: PatientAccount): void }) {
  const { can } = useSession();
  const [acc, setAcc] = useState<PatientAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null | undefined>(undefined);
  const [prefill, setPrefill] = useState<{ amountKurus: number; note: string } | null>(null);
  const payFor = (planId: string, amountKurus: number, note: string) => { setPrefill({ amountKurus, note }); setPaying(planId); };
  const [planning, setPlanning] = useState<PlanAccount | null>(null);
  const load = () => api.account(patientId).then((a) => { setAcc(a); onAccount?.(a); }, (e) => setError(e.message));
  useEffect(() => { load(); }, [patientId]);
  async function cancel(id: string) {
    const reason = prompt('İptal gerekçesi (en az 5 karakter):');
    if (!reason) return;
    try { await api.cancelPayment(id, reason); onToast('Ödeme kaydı iptal edildi.'); load(); } catch (e) { setError((e as Error).message); }
  }
  if (!acc) return <div className="glass card">{error ? <div className="alert" role="alert">{error}</div> : <p className="muted">Yükleniyor…</p>}</div>;
  return (
    <div className="glass card pay">
      <div className="card-head">
        <div><h2>Ödemeler</h2><span className="muted">Hastanın tedavi tutarı, yaptığı ödemeler ve kalan borcu. Klinikte alınan ödemeyi "Ödeme al" ile kaydedin.</span></div>
        {can('odeme:yaz') && <button className="btn primary small" onClick={() => { setPrefill(null); setPaying(null); }}><Plus size={14} strokeWidth={1.5} />Ödeme al</button>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="pay-sum">
        <Stat label="Tedavi tutarı" v={tl(acc.totalKurus)} />
        <Stat label="Ödenen" v={tl(acc.paidKurus)} />
        {acc.remainingKurus < 0
          ? <Stat label="Fazla ödeme (avans)" v={tl(-acc.remainingKurus)} strong />
          : <Stat label="Kalan borç" v={tl(acc.remainingKurus)} strong />}
        <Stat label="Gecikmiş taksit" v={tl(acc.lateKurus)} tone={acc.lateKurus ? 'danger' : undefined} />
      </div>
      {acc.openingKurus !== 0 && <p className="muted">Eski sistemden devreden borç: {tl(acc.openingKurus)}</p>}
      {acc.generalPaidKurus > 0 && acc.plans.length > 0 && <p className="note-line small">{tl(acc.generalPaidKurus)} ödeme bir tedavi planına bağlı değil: plan satırındaki "kalan"da görünmez, yukarıdaki toplam hesaba dahildir. Ödemeyi plana bağlamak için plandaki "Ödeme al" ile girin.</p>}
      {acc.plans.length === 0 && <p className="muted">Onaylanmış tedavi planı yok; ödeme yine de alınabilir.</p>}
      {acc.plans.map((p) => (
        <section key={p.planId} className="pay-plan">
          <header>
            <div><strong>{p.title}</strong> <small className="muted">{p.doctor.name}</small></div>
            <span>{tl(p.paidKurus)} / {tl(p.totalKurus)} · kalan <b>{tl(p.remainingKurus)}</b></span>
            {can('odeme:yaz') && <button className="btn small" onClick={() => setPlanning(p)}>{p.paymentPlan ? 'Ödeme planını değiştir' : 'Ödeme planı'}</button>}
            {can('odeme:yaz') && <button className="btn small" onClick={() => { setPrefill(null); setPaying(p.planId); }}>Ödeme al</button>}
          </header>
          {p.paymentPlan && (
            <table className="pay-table">
              <caption>{PAYMENT_PLAN_TYPES[p.paymentPlan.type]}{p.paymentPlan.downKurus ? ` · peşinat ${tl(p.paymentPlan.downKurus)}` : ''}{p.paymentPlan.note ? ` · ${p.paymentPlan.note}` : ''}</caption>
              <thead><tr><th>#</th><th>Vade</th><th>Tutar</th><th>Ödenen</th><th>Durum</th><th><span className="sr">İşlem</span></th></tr></thead>
              <tbody>
                {p.paymentPlan.downKurus > 0 && (() => {
                  const dp = Math.min(p.paymentPlan.downKurus, Math.max(0, p.paidKurus));
                  const st = dp >= p.paymentPlan.downKurus ? 'ODENDI' : dp > 0 ? 'KISMI' : 'BEKLIYOR';
                  return (
                    <tr><td>P</td><td>Peşinat</td><td>{tl(p.paymentPlan.downKurus)}</td><td>{tl(dp)}</td>
                      <td><span className={`badge tiny ${ST[st][0]}`}>{ST[st][1]}</span></td>
                      <td>{can('odeme:yaz') && st !== 'ODENDI' && <PayBtn label="Peşinat" onClick={() => payFor(p.planId, p.paymentPlan!.downKurus - dp, 'Peşinat')} />}</td></tr>
                  );
                })()}
                {p.paymentPlan.installments.map((i) => (
                  <tr key={i.id}><td>{i.no}</td><td>{dt(i.dueDate)}</td><td>{tl(i.amountKurus)}</td><td>{tl(i.paidKurus)}</td>
                    <td><span className={`badge tiny ${ST[i.status][0]}`}>{ST[i.status][1]}{i.lateDays ? ` ${i.lateDays} gün` : ''}</span></td>
                    <td>{can('odeme:yaz') && i.status !== 'ODENDI' && <PayBtn label={`${i.no}. taksit`} onClick={() => payFor(p.planId, i.amountKurus - i.paidKurus, `${i.no}. taksit`)} />}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          {p.paymentPlan && p.paymentPlan.downKurus + p.paymentPlan.installments.reduce((n, i) => n + i.amountKurus, 0) !== p.totalKurus && (
            <p className="note-line small">Tedavi tutarı ({tl(p.totalKurus)}) ödeme planı toplamıyla uyuşmuyor; "Ödeme planını değiştir" ile güncelleyin.</p>
          )}
        </section>
      ))}
      <h3>Yapılan ödemeler</h3>
      {acc.payments.length === 0 && <p className="muted">Kayıt yok.</p>}
      <ul className="tpl-list">
        {acc.payments.map((x) => (
          <li key={x.id} className={x.cancelledAt ? 'pay-cancelled' : ''}>
            <div>
              <strong>{x.refund ? 'İade −' : ''}{tl(x.amountKurus)}</strong> <small className="muted">{dt(x.paidAt)} · {PAYMENT_METHODS[x.method]}{x.cardInstallments && x.cardInstallments > 1 ? ` (${x.cardInstallments} taksit)` : ''} · {x.planTitle ?? 'Plana bağlı değil'}</small>
              <small className="muted block">{x.by}{x.note ? ` · ${x.note}` : ''}{x.cancelledAt ? ` · İPTAL: ${x.cancelReason}` : ''}</small>
            </div>
            {can('odeme:yaz') && !x.cancelledAt && <button className="icon-btn small plain" onClick={() => cancel(x.id)} aria-label="Ödeme kaydını iptal et" title="Ödeme kaydını iptal et"><Ban size={14} strokeWidth={1.5} /></button>}
          </li>
        ))}
      </ul>
      {paying !== undefined && <PaymentDialog acc={acc} planId={paying} prefill={prefill} onClose={() => setPaying(undefined)} onSaved={() => { setPaying(undefined); onToast('Ödeme kaydedildi.'); load(); }} />}
      {planning && <PlanDialog plan={planning} onClose={() => setPlanning(null)} onSaved={() => { setPlanning(null); onToast('Ödeme planı kaydedildi.'); load(); }} />}
    </div>
  );
}

function PayBtn({ label, onClick }: { label: string; onClick(): void }) {
  return <button type="button" className="icon-btn small plain" onClick={onClick} aria-label={`${label} için ödeme al`} title={`${label} için ödeme al`}><HandCoins size={14} strokeWidth={1.5} /></button>;
}

function Stat({ label, v, strong, tone }: { label: string; v: string; strong?: boolean; tone?: string }) {
  return <div className={`pay-stat ${tone ?? ''}`}><small className="muted">{label}</small>{strong ? <b>{v}</b> : <span>{v}</span>}</div>;
}

export function Sheet({ title, onClose, onSubmit, error, children }: { title: string; onClose(): void; onSubmit(e: FormEvent): void; error: string | null; children: ReactNode }) {
  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog sheet-panel" onSubmit={onSubmit} role="dialog" aria-modal="true" aria-label={title} noValidate>
          <header><h2>{title}</h2><button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button></header>
          {error && <div className="alert" role="alert">{error}</div>}
          {children}
        </form>
      </div>
    </Portal>
  );
}

/** Ö-03 Tahsilat girişi. */
function PaymentDialog({ acc, planId, prefill, onClose, onSaved }: { acc: PatientAccount; planId: string | null; prefill?: { amountKurus: number; note: string } | null; onClose(): void; onSaved(): void }) {
  const [f, setF] = useState({ planId: planId ?? acc.plans[0]?.planId ?? '', amount: prefill ? String(prefill.amountKurus / 100).replace('.', ',') : '', method: 'NAKIT' as PaymentMethod, card: '1', paidAt: clinicDate(), note: prefill?.note ?? '', refund: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const card = f.method === 'KART' || f.method === 'MAIL_ORDER';
  async function save(e: FormEvent) {
    e.preventDefault();
    const k = parseTlToKurus(f.amount);
    if (!k || k <= 0) return setError('Tutar gerekli.');
    setBusy(true);
    try {
      await api.addPayment(acc.patientId, { planId: f.planId || null, amountKurus: k, method: f.method, cardInstallments: card ? Number(f.card) : null, refund: f.refund, paidAt: f.paidAt, note: f.note || null });
      onSaved();
    } catch (err) { setError(err instanceof ApiError ? err.message : 'Kaydedilemedi.'); setBusy(false); }
  }
  return (
    <Sheet title="Ödeme al" onClose={onClose} onSubmit={save} error={error}>
      <div className="field"><label htmlFor="py-plan">Plan</label>
        <Select id="py-plan" value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })}>
          {acc.plans.map((p) => <option key={p.planId} value={p.planId}>{p.title} · kalan {tl(p.remainingKurus)}</option>)}
          <option value="">Genel / açılış bakiyesi</option>
        </Select></div>
      <div className="field"><label htmlFor="py-a">Tutar (₺)</label><input id="py-a" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="Ör. 2.500" /></div>
      <div className="field"><label htmlFor="py-m">Ödeme türü</label>
        <Select id="py-m" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as PaymentMethod })}>
          {Object.entries(PAYMENT_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select></div>
      {card && <div className="field"><label htmlFor="py-c">Banka taksiti</label><input id="py-c" type="number" min={1} max={18} value={f.card} onChange={(e) => setF({ ...f, card: e.target.value })} /></div>}
      <div className="field"><label htmlFor="py-d">Tarih</label><DateInput id="py-d" max={clinicDate()} value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} /></div>
      <div className="field"><label htmlFor="py-n">Not</label><input id="py-n" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      <label className="check"><input type="checkbox" checked={f.refund} onChange={(e) => setF({ ...f, refund: e.target.checked })} /> İade (hastaya geri ödendi)</label>
      <footer><button type="button" className="btn" onClick={onClose}>Vazgeç</button><button className="btn primary" disabled={busy}>Kaydet</button></footer>
    </Sheet>
  );
}

/** Ö-02 Ödeme planı: peşin / taksit / senet. */
function PlanDialog({ plan, onClose, onSaved }: { plan: PlanAccount; onClose(): void; onSaved(): void }) {
  const cur = plan.paymentPlan;
  const [type, setType] = useState<PaymentPlanType>(cur?.type ?? 'TAKSIT');
  const [down, setDown] = useState(cur ? String(cur.downKurus / 100) : '0');
  const [count, setCount] = useState(String(cur?.installments.length || 3));
  const [first, setFirst] = useState(cur?.installments[0]?.dueDate ?? clinicDate());
  const [rows, setRows] = useState(cur?.installments.map((i) => ({ dueDate: i.dueDate, amount: String(i.amountKurus / 100) })) ?? []);
  const [note, setNote] = useState(cur?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const downK = parseTlToKurus(down || '0') ?? 0;
  const rest = plan.totalKurus - downK;
  function generate() {
    const n = type === 'PESIN' ? 1 : Math.max(1, Number(count) || 1);
    setRows(rest > 0 ? splitInstallments(rest, n, first).map((r) => ({ dueDate: r.dueDate, amount: String(r.amountKurus / 100).replace('.', ',') })) : []);
  }
  const sum = rows.reduce((n, r) => n + (parseTlToKurus(r.amount) ?? 0), 0);
  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api.savePaymentPlan(plan.planId, { type, downKurus: downK, note: note || null, installments: rows.map((r) => ({ dueDate: r.dueDate, amountKurus: parseTlToKurus(r.amount) ?? 0 })) });
      onSaved();
    } catch (err) { setError((err as Error).message); }
  }
  return (
    <Sheet title={`Ödeme planı · ${plan.title}`} onClose={onClose} onSubmit={save} error={error}>
      <p className="muted">Plan tutarı {tl(plan.totalKurus)}. Hastaya giden hatırlatma mesajında tutar yer almaz.</p>
      <div className="var-chips">{Object.entries(PAYMENT_PLAN_TYPES).map(([k, v]) => <button key={k} type="button" className={`chip ${type === k ? 'on' : ''}`} onClick={() => setType(k as PaymentPlanType)}>{v}</button>)}</div>
      <div className="pay-gen">
        <div className="field"><label htmlFor="pp-d">Peşinat (₺)</label><input id="pp-d" inputMode="decimal" value={down} onChange={(e) => setDown(e.target.value)} /></div>
        {type !== 'PESIN' && <div className="field"><label htmlFor="pp-c">{type === 'SENET' ? 'Senet sayısı' : 'Taksit sayısı'}</label><input id="pp-c" type="number" min={1} max={60} value={count} onChange={(e) => setCount(e.target.value)} /></div>}
        <div className="field"><label htmlFor="pp-f">İlk vade</label><DateInput id="pp-f" value={first} onChange={(e) => setFirst(e.target.value)} /></div>
        <button type="button" className="btn small" onClick={generate}>Vadeleri oluştur</button>
      </div>
      {rows.map((r, i) => (
        <div className="pay-row" key={i}>
          <span>{i + 1}.</span>
          <DateInput aria-label={`${i + 1}. vade`} value={r.dueDate} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))} />
          <input inputMode="decimal" aria-label={`${i + 1}. tutar`} value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
        </div>
      ))}
      <p className={sum === rest ? 'muted' : 'err'}>Vadelerin toplamı {tl(sum)} · olması gereken {tl(rest)}</p>
      <div className="field"><label htmlFor="pp-n">Not</label><input id="pp-n" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ör. mail order, senet no" /></div>
      <footer><button type="button" className="btn" onClick={onClose}>Vazgeç</button><button className="btn primary">Kaydet</button></footer>
    </Sheet>
  );
}

/** Ö-04 Ödemeler sayfası: geciken / vadesi yaklaşan taksitler ve gün sonu kasa. */
export function PaymentsPage() {
  const { can } = useSession();
  const [day, setDay] = useState(clinicDate());
  const [o, setO] = useState<PaymentOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.paymentOverview(day).then(setO, (e) => setError(e.message));
  const changed = useDataVersion();
  useEffect(() => { load(); }, [day, changed]);
  async function remind(d: DueInstallment) {
    try { await api.remindInstallment(d.id); load(); } catch (e) { setError((e as Error).message); }
  }
  const list = (title: string, items: DueInstallment[]) => (
    <div className="glass card">
      <div className="card-head"><h2>{title}</h2><span className="muted">{items.length}</span></div>
      {items.length === 0 && <p className="muted">Kayıt yok.</p>}
      <ul className="tpl-list">
        {items.map((d) => (
          <li key={d.id}>
            <div>
              <PatientName id={d.patient.id} name={d.patient.name} tab="odeme" /> <small className="muted">{d.planTitle} · {d.doctor.name}</small>
              <small className="muted block">{PAYMENT_PLAN_TYPES[d.type]} {d.no}/{d.count} · vade {dt(d.dueDate)} · {tl(d.amountKurus - d.paidKurus)}{d.remindedAt ? ` · hatırlatıldı ${new Date(d.remindedAt).toLocaleDateString('tr-TR')}` : ''}</small>
            </div>
            {d.lateDays > 0 && <span className="badge tiny danger">{d.lateDays} gün</span>}
            {can('odeme:yaz') && <button className="icon-btn small plain" onClick={() => remind(d)} title="Hastaya hatırlat (tutarsız)" aria-label="Hatırlat"><BellRing size={14} strokeWidth={1.5} /></button>}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="page pay-page">
      <div className="page-head"><h1>Ödemeler</h1></div>
      {error && <div className="alert" role="alert">{error}</div>}
      {o && list('Geciken taksitler', o.late)}
      {o && list('Vadesi yaklaşan (7 gün)', o.upcoming)}
      {o && (
        <div className="glass card">
          <div className="card-head"><h2>Gün sonu kasa</h2><DateInput aria-label="Gün" max={clinicDate()} value={day} onChange={(e) => setDay(e.target.value)} /></div>
          <div className="pay-sum">
            {Object.entries(PAYMENT_METHODS).map(([k, v]) => <Stat key={k} label={v} v={tl(o.dayTotals[k as PaymentMethod] ?? 0)} />)}
            <Stat label="Toplam" strong v={tl(Object.values(o.dayTotals).reduce((n, x) => n + (x ?? 0), 0))} />
          </div>
          <CashClose o={o} onDone={load} />
          <ul className="tpl-list">
            {o.dayPayments.map((x) => <li key={x.id}><div><PatientName id={x.patientId} name={x.patientName} tab="odeme" /> <small className="muted">{x.refund ? 'İade −' : ''}{tl(x.amountKurus)} · {PAYMENT_METHODS[x.method]} · {x.by}</small></div></li>)}
          </ul>
        </div>
      )}
      {can('hakedis:oku') && <Earnings />}
    </div>
  );
}

/** DENT-22: gün sonu nakit sayımı ve kapanış. Kapanan güne ödeme girilmez. */
function CashClose({ o, onDone }: { o: PaymentOverview; onDone(): void }) {
  const { can } = useSession();
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const c = o.closing;
  if (c) {
    return (
      <p className={`pay-close ${c.diffKurus ? 'off' : 'ok'}`}>
        Kasa kapatıldı · sayılan nakit {tl(c.countedKurus)} · beklenen {tl(c.expectedCashKurus)} · fark {c.diffKurus > 0 ? '+' : ''}{tl(c.diffKurus)}
        <small className="muted block">{c.by} · {new Date(c.at).toLocaleString('tr-TR')}{c.note ? ` · ${c.note}` : ''}</small>
      </p>
    );
  }
  if (!can('odeme:yaz')) return null;
  async function close(e: FormEvent) {
    e.preventDefault();
    const k = parseTlToKurus(counted);
    if (k === null) return setError('Sayılan nakit tutarını girin.');
    try { await api.closeCashDay({ day: o.day, countedKurus: k, note: note || null }); setCounted(''); setNote(''); setError(null); onDone(); } catch (err) { setError((err as Error).message); }
  }
  return (
    <form className="pay-close-form" onSubmit={close}>
      <input aria-label="Sayılan nakit" inputMode="decimal" placeholder="Sayılan nakit (₺)" value={counted} onChange={(e) => setCounted(e.target.value)} />
      <input aria-label="Not" placeholder="Not (fark varsa)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn primary small">Günü kapat</button>
      {error && <div className="alert" role="alert">{error}</div>}
    </form>
  );
}

const lastMonths = (n: number) => {
  const [y, m] = clinicDate().split('-').map(Number);
  return Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(y, m - 1 - i, 1)); return d.toISOString().slice(0, 7); });
};
const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });

/** DENT-22: ay sonu hekim hakedişi. Yalnız hekimler görür; hekim kendi satırını, yönetici hepsini. Yönetici biten ayı kilitler. */
function Earnings() {
  const { user } = useSession();
  const months = lastMonths(12);
  const [month, setMonth] = useState(months[1]);
  const [v, setV] = useState<EarningsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.earnings(month).then((x) => { setV(x); setError(null); }, (e) => setError(e.message));
  useEffect(() => { load(); }, [month]);
  const admin = user?.role === 'YONETICI';
  async function lock() {
    try { setV(await api.lockEarnings(month)); } catch (e) { setError((e as Error).message); }
  }
  const sum = (k: 'doctorKurus' | 'bonusKurus' | 'companyKurus' | 'netKurus') => v?.rows.reduce((n, r) => n + r[k], 0) ?? 0;
  return (
    <div className="glass card">
      <div className="card-head">
        <h2>Hekim hakedişi</h2>
        <Select aria-label="Ay" value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
        </Select>
      </div>
      <p className="muted small">Net kâr = tahsilat − iade − lab maliyeti. Hekim %{EARNING_RULES.HEKIM.doctorPct}, şirket %{EARNING_RULES.HEKIM.companyPct}; gece hekimine ayrıca %{EARNING_RULES.GECE_HEKIMI.bonusPct} gece primi.</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {v && (
        <>
          <table className="pay-table">
            <thead><tr><th>Hekim</th><th>Tahsilat</th><th>İade</th><th>Lab</th><th>Net kâr</th><th>Hekim payı</th><th>Prim</th><th>Şirket payı</th></tr></thead>
            <tbody>
              {v.rows.map((r) => (
                <tr key={r.doctor.id}>
                  <td>{r.doctor.name}</td><td>{tl(r.collectedKurus)}</td><td>{tl(r.refundKurus)}</td><td>{tl(r.labKurus)}</td>
                  <td>{tl(r.netKurus)}</td><td>{tl(r.doctorKurus)}</td><td>{r.bonusKurus ? tl(r.bonusKurus) : '—'}</td><td>{tl(r.companyKurus)}</td>
                </tr>
              ))}
              {v.rows.length === 0 && <tr><td colSpan={8} className="muted">Kayıt yok.</td></tr>}
            </tbody>
            {admin && v.rows.length > 1 && (
              <tfoot><tr><td>Toplam</td><td colSpan={3} /><td>{tl(sum('netKurus'))}</td><td>{tl(sum('doctorKurus'))}</td><td>{tl(sum('bonusKurus'))}</td><td>{tl(sum('companyKurus'))}</td></tr></tfoot>
            )}
          </table>
          {admin && !!v.unassignedKurus && <p className="muted small">Plana bağlı olmayan tahsilat {tl(v.unassignedKurus)} hakedişe girmedi.</p>}
          <div className="pay-lock">
            {v.locked
              ? <span className="badge tiny">Kilitli · {v.locked.by} · {new Date(v.locked.at).toLocaleDateString('tr-TR')}</span>
              : admin && month < months[0] && <button className="btn small" onClick={lock}>Ayı kilitle</button>}
          </div>
        </>
      )}
    </div>
  );
}

/** Genel Bakış: geciken taksit uyarısı (hekim + asistan). */
export function PaymentAlerts() {
  const [late, setLate] = useState<DueInstallment[]>([]);
  useEffect(() => { api.paymentOverview().then((o) => setLate(o.late), () => setLate([])); }, []);
  if (!late.length) return null;
  return (
    <div className="alert warn lab-alert" role="status">
      <AlertTriangle size={16} strokeWidth={1.5} />
      <span>{late.length} taksit gecikti: {late.slice(0, 3).map((d, i) => <Fragment key={d.id}>{i > 0 && '; '}<PatientName id={d.patient.id} name={d.patient.name} tab="odeme" /> ({d.lateDays} gün)</Fragment>)}{late.length > 3 && ` ve ${late.length - 3} taksit daha`}.</span>
      <a className="btn small" href="#odemeler">Ödemeler</a>
    </div>
  );
}
