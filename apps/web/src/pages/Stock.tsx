import {
  CYCLE_RESULTS, DEVICE_EVENT_LABELS, STOCK_KIND_LABELS, STOCK_KINDS, STOCK_MOVE_LABELS,
  type AutoclaveCycleView, type CycleResult, type DeviceEventType, type DeviceView, type DueState, type StockItemView, type StockKind, type StockMoveView, type StockOverview,
} from '@dentclub/shared';
import { Camera, ClipboardCopy, PackagePlus, Plus, ScanBarcode, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { PatientName } from '../components/PatientName';
import { Portal } from '../components/Portal';
import { DateInput, SearchInput, Select } from '../components/ui';
import { addDays, clinicDate, shortDay } from '../format';
import './stock.css';

type Tab = 'malzeme' | 'siparis' | 'hareket' | 'cihaz' | 'steril';
const TABS: [Tab, string][] = [['malzeme', 'Malzemeler'], ['siparis', 'Sipariş listesi'], ['hareket', 'Hareketler ve ÜTS'], ['cihaz', 'Cihazlar'], ['steril', 'Sterilizasyon']];
const day = (d: string | null) => (d ? shortDay(`${d}T12:00:00+03:00`) : '–');
const at = (iso: string) => shortDay(iso);
const ic = { size: 16, strokeWidth: 1.5 } as const;

function Due({ s, date, label }: { s: DueState | null; date: string | null; label?: string }) {
  if (!date) return <span className="muted">–</span>;
  return (
    <span className="due">
      {day(date)}
      {s === 'GECTI' && <span className="badge tiny warn">{label ?? 'Geçti'}</span>}
      {s === 'YAKIN' && <span className="badge tiny info">Yaklaşıyor</span>}
    </span>
  );
}

/** Z-01 malzemeler · Z-02 malzeme kartı/mal kabul · Z-03 sipariş listesi · Z-04 cihazlar · Z-05 otoklav · Z-06 ÜTS izleme. */
export function StockPage() {
  const [tab, setTab] = useState<Tab>('malzeme');
  const [ov, setOv] = useState<StockOverview | null>(null);
  const [v, setV] = useState(0);
  const changed = useCallback(() => setV((x) => x + 1), []);
  useEffect(() => {
    api.stockOverview().then(setOv, () => {});
  }, [v]);
  const kpi: [string, number | undefined, Tab, boolean][] = [
    ['Minimum seviyede', ov?.low, 'siparis', !!ov?.low],
    ['SKT yaklaşan lot', ov?.expiring, 'malzeme', false],
    ['SKT geçmiş lot', ov?.expired, 'malzeme', !!ov?.expired],
    ['Kalibrasyon / bakım', ov?.devicesDue, 'cihaz', !!ov?.devicesDue],
    ['Başarısız çevrim (30 gün)', ov?.failedCycles, 'steril', !!ov?.failedCycles],
  ];
  return (
    <section className="page stock-page">
      <header className="page-head">
        <div>
          <h1>Stok ve sterilizasyon</h1>
          <p>Malzeme, implant lot/seri ve SKT takibi; cihaz kalibrasyon ve bakımları; otoklav çevrim kayıtları.</p>
        </div>
      </header>
      <div className="stock-kpis">
        {kpi.map(([l, n, t, bad]) => (
          <button key={l} type="button" className={`glass card stock-kpi ${bad ? 'bad' : ''}`} onClick={() => setTab(t)}>
            <span>{l}</span>
            <b>{n ?? '–'}</b>
          </button>
        ))}
      </div>
      <div className="seg stock-tabs" role="group" aria-label="Bölüm">
        {TABS.map(([t, l]) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{l}</button>)}
      </div>
      {tab === 'malzeme' && <Items version={v} onChanged={changed} />}
      {tab === 'siparis' && <Orders version={v} onChanged={changed} />}
      {tab === 'hareket' && <Moves />}
      {tab === 'cihaz' && <Devices version={v} onChanged={changed} />}
      {tab === 'steril' && <Cycles version={v} onChanged={changed} />}
    </section>
  );
}

function Dialog({ title, onClose, onSubmit, children, wide }: { title: string; onClose(): void; onSubmit?(e: FormEvent): void; children: ReactNode; wide?: boolean }) {
  const Tag = onSubmit ? 'form' : 'div';
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <Tag className={`dialog ${wide ? 'wide' : ''}`} onSubmit={onSubmit} role="dialog" aria-modal="true" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X {...ic} /></button>
          </header>
          {children}
        </Tag>
      </div>
    </Portal>
  );
}

function useSubmit<T>(run: () => Promise<T>, done: (r: T) => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      done(await run());
    } catch (err) {
      setError(err instanceof ApiError && err.fields?.length ? err.fields.map((f) => f.message).join(' · ') : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { submit, error, busy };
}

function Foot({ busy, onClose, label = 'Kaydet' }: { busy: boolean; onClose(): void; label?: string }) {
  return (
    <footer className="row end">
      <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
      <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : label}</button>
    </footer>
  );
}

// ── Z-01 / Z-02 ──
function Items({ version, onChanged }: { version: number; onChanged(): void }) {
  const [list, setList] = useState<StockItemView[] | null>(null);
  const [all, setAll] = useState(false);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [edit, setEdit] = useState<StockItemView | 'new' | null>(null);
  const [receive, setReceive] = useState<StockItemView | null>(null);
  const [adjust, setAdjust] = useState<StockItemView | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.stockItems(all).then(setList, (e) => setError(e.message));
  }, [all, version]);
  const k = q.trim().toLocaleLowerCase('tr');
  const shown = list?.filter((i) => (!kind || i.kind === kind) && (!k || `${i.name} ${i.brand ?? ''} ${i.utsCode ?? ''}`.toLocaleLowerCase('tr').includes(k)));
  const saved = () => {
    setEdit(null);
    setReceive(null);
    setAdjust(null);
    onChanged();
  };
  return (
    <div className="glass card">
      <div className="row stock-filters">
        <SearchInput aria-label="Malzeme ara" placeholder="Malzeme, marka ya da ÜTS no" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select aria-label="Tür" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tüm türler</option>
          {STOCK_KINDS.map((x) => <option key={x} value={x}>{STOCK_KIND_LABELS[x]}</option>)}
        </Select>
        <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Pasifler de</label>
        <span className="grow" />
        <button className="btn primary" onClick={() => setEdit('new')}><Plus {...ic} />Yeni malzeme</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="appt-table">
          <thead><tr><th>Malzeme</th><th>Tür</th><th className="num">Stok</th><th className="num">Minimum</th><th>En yakın SKT</th><th /></tr></thead>
          <tbody>
            {shown?.map((i) => (
              <StockRow key={i.id} i={i} open={open === i.id} onToggle={() => setOpen(open === i.id ? null : i.id)} onReceive={() => setReceive(i)} onAdjust={() => setAdjust(i)} onEdit={() => setEdit(i)} />
            ))}
            {shown && !shown.length && <tr><td colSpan={6} className="muted">Malzeme yok.</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <ItemForm item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={saved} />}
      {receive && <ReceiveForm item={receive} onClose={() => setReceive(null)} onSaved={saved} />}
      {adjust && <AdjustForm item={adjust} onClose={() => setAdjust(null)} onSaved={saved} />}
    </div>
  );
}

function StockRow({ i, open, onToggle, onReceive, onAdjust, onEdit }: { i: StockItemView; open: boolean; onToggle(): void; onReceive(): void; onAdjust(): void; onEdit(): void }) {
  const near = i.lots.find((l) => l.expiryDate);
  return (
    <>
      <tr className={`clickable ${i.low ? 'late' : ''}`} onClick={onToggle} aria-expanded={open}>
        <td>{i.name}{!i.active && <span className="badge tiny muted">Pasif</span>}<small className="muted block">{[i.brand, i.utsCode && `ÜTS ${i.utsCode}`].filter(Boolean).join(' · ') || ' '}</small></td>
        <td><span className="badge tiny">{STOCK_KIND_LABELS[i.kind]}</span></td>
        <td className="num">{i.qty} {i.unit}{i.low && <span className="badge tiny warn">Az</span>}</td>
        <td className="num">{i.minQty}</td>
        <td>{near ? <Due s={i.expiry} date={near.expiryDate} /> : <span className="muted">–</span>}</td>
        <td className="row end" onClick={(e) => e.stopPropagation()}>
          <button className="btn small" onClick={onReceive}><PackagePlus {...ic} />Giriş</button>
          <button className="btn small" onClick={onAdjust}>Sayım / imha</button>
          <button className="btn small" onClick={onEdit}>Düzenle</button>
        </td>
      </tr>
      {open && (
        <tr className="stock-lots">
          <td colSpan={6}>
            {i.lots.length ? (
              <ul>
                {i.lots.map((l) => (
                  <li key={l.id}>
                    <span>{[l.serialNo && `Seri ${l.serialNo}`, l.lotNo && `Lot ${l.lotNo}`, l.barcode && `Barkod ${l.barcode}`].filter(Boolean).join(' · ') || 'Genel stok'}</span>
                    <span className="num">{l.qty} {i.unit}</span>
                    <span>{l.expiryDate ? <>SKT <Due s={l.expiry} date={l.expiryDate} /></> : <span className="muted">SKT yok</span>}</span>
                    <small className="muted">Giriş {day(l.receivedAt)}</small>
                  </li>
                ))}
              </ul>
            ) : <span className="muted">Stokta yok.</span>}
            {i.note && <p className="muted">{i.note}</p>}
          </td>
        </tr>
      )}
    </>
  );
}

function ItemForm({ item, onClose, onSaved }: { item: StockItemView | null; onClose(): void; onSaved(): void }) {
  const [f, setF] = useState({
    name: item?.name ?? '', kind: (item?.kind ?? 'SARF') as StockKind, brand: item?.brand ?? '', unit: item?.unit ?? 'adet', minQty: String(item?.minQty ?? 0),
    utsCode: item?.utsCode ?? '', trackLots: item?.trackLots ?? false, active: item?.active ?? true, note: item?.note ?? '',
  });
  const { submit, error, busy } = useSubmit(
    () => api.saveStockItem({ ...f, minQty: Number(f.minQty) || 0, brand: f.brand || null, utsCode: f.utsCode || null, note: f.note || null }, item?.id),
    onSaved,
  );
  return (
    <Dialog title={item ? 'Malzeme kartı' : 'Yeni malzeme'} onClose={onClose} onSubmit={submit} wide>
      <div className="stock-grid">
        <div className="field full"><label htmlFor="si-n">Malzeme adı</label><input id="si-n" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field">
          <label htmlFor="si-k">Tür</label>
          <Select id="si-k" value={f.kind} onChange={(e) => { const kind = e.target.value as StockKind; setF({ ...f, kind, trackLots: kind === 'IMPLANT' || kind === 'GREFT' ? true : f.trackLots }); }}>
            {STOCK_KINDS.map((x) => <option key={x} value={x}>{STOCK_KIND_LABELS[x]}</option>)}
          </Select>
        </div>
        <div className="field"><label htmlFor="si-b">Marka</label><input id="si-b" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} /></div>
        <div className="field"><label htmlFor="si-u">Birim</label><input id="si-u" required value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="adet, kutu, şırınga" /></div>
        <div className="field"><label htmlFor="si-m">Minimum stok</label><input id="si-m" inputMode="numeric" value={f.minQty} onChange={(e) => setF({ ...f, minQty: e.target.value.replace(/\D/g, '') })} /></div>
        <div className="field full"><label htmlFor="si-uts"><ScanBarcode size={12} strokeWidth={1.5} /> ÜTS ürün no / GTIN</label><input id="si-uts" value={f.utsCode} onChange={(e) => setF({ ...f, utsCode: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} /></div>
        <label className="check full"><input type="checkbox" checked={f.trackLots} onChange={(e) => setF({ ...f, trackLots: e.target.checked })} />Lot / seri no ve son kullanma tarihi izlensin (seansta stoktan düşer)</label>
        <div className="field full"><label htmlFor="si-not">Not</label><input id="si-not" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        {item && <label className="check full"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Aktif</label>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <Foot busy={busy} onClose={onClose} />
    </Dialog>
  );
}

function ReceiveForm({ item, onClose, onSaved }: { item: StockItemView; onClose(): void; onSaved(): void }) {
  const [f, setF] = useState({ qty: '1', lotNo: '', serialNo: '', barcode: '', expiryDate: '', note: '' });
  const { submit, error, busy } = useSubmit(
    () => api.receiveStock(item.id, { qty: Number(f.qty) || 0, lotNo: f.lotNo || null, serialNo: f.serialNo || null, barcode: f.barcode || null, expiryDate: f.expiryDate || null, note: f.note || null }),
    onSaved,
  );
  const noEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && e.preventDefault();
  return (
    <Dialog title={`Mal kabul · ${item.name}`} onClose={onClose} onSubmit={submit} wide>
      <div className="stock-grid">
        <div className="field"><label htmlFor="r-q">Adet ({item.unit})</label><input id="r-q" inputMode="numeric" required value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, '') })} /></div>
        <div className="field"><label htmlFor="r-e">Son kullanma tarihi{item.trackLots ? '' : ' (varsa)'}</label><DateInput id="r-e" required={item.trackLots} min={clinicDate()} value={f.expiryDate} onChange={(e) => setF({ ...f, expiryDate: e.target.value })} /></div>
        {item.trackLots && <>
          <div className="field"><label htmlFor="r-l">Lot no</label><input id="r-l" value={f.lotNo} onKeyDown={noEnter} onChange={(e) => setF({ ...f, lotNo: e.target.value })} /></div>
          <div className="field"><label htmlFor="r-s">Seri no (implantta adet 1)</label><input id="r-s" value={f.serialNo} onKeyDown={noEnter} onChange={(e) => setF({ ...f, serialNo: e.target.value, qty: e.target.value ? '1' : f.qty })} /></div>
          <div className="field full"><label htmlFor="r-b"><ScanBarcode size={12} strokeWidth={1.5} /> Barkod (okutun)</label><input id="r-b" value={f.barcode} onKeyDown={noEnter} onChange={(e) => setF({ ...f, barcode: e.target.value })} /></div>
        </>}
        <div className="field full"><label htmlFor="r-n">Not (tedarikçi, irsaliye)</label><input id="r-n" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <Foot busy={busy} onClose={onClose} label="Stoğa al" />
    </Dialog>
  );
}

function AdjustForm({ item, onClose, onSaved }: { item: StockItemView; onClose(): void; onSaved(): void }) {
  const [f, setF] = useState({ type: 'SAYIM' as 'SAYIM' | 'IMHA', lotId: item.trackLots ? item.lots[0]?.id ?? '' : '', count: '', note: '' });
  const lot = item.trackLots ? item.lots.find((l) => l.id === f.lotId) : null;
  const current = item.trackLots ? lot?.qty ?? 0 : item.qty;
  // Sayımda sayılan adet girilir, fark hesaplanır; imhada düşülecek adet girilir
  const delta = f.count === '' ? 0 : f.type === 'SAYIM' ? Number(f.count) - current : -Number(f.count);
  const { submit, error, busy } = useSubmit(() => api.adjustStock(item.id, { type: f.type, lotId: f.lotId || null, delta, note: f.note }), onSaved);
  return (
    <Dialog title={`Sayım / imha · ${item.name}`} onClose={onClose} onSubmit={submit}>
      <div className="seg" role="group" aria-label="İşlem">
        {(['SAYIM', 'IMHA'] as const).map((t) => <button type="button" key={t} aria-pressed={f.type === t} onClick={() => setF({ ...f, type: t, count: '' })}>{STOCK_MOVE_LABELS[t]}</button>)}
      </div>
      {item.trackLots && (
        <div className="field">
          <label htmlFor="a-l">Lot</label>
          <Select id="a-l" value={f.lotId} onChange={(e) => setF({ ...f, lotId: e.target.value })}>
            {item.lots.map((l) => <option key={l.id} value={l.id}>{[l.serialNo, l.lotNo].filter(Boolean).join(' · ')} — {l.qty} {item.unit}{l.expiryDate ? ` · SKT ${day(l.expiryDate)}` : ''}</option>)}
          </Select>
        </div>
      )}
      <div className="field">
        <label htmlFor="a-c">{f.type === 'SAYIM' ? `Sayılan adet (kayıtta ${current})` : 'İmha edilen adet'}</label>
        <input id="a-c" inputMode="numeric" required value={f.count} onChange={(e) => setF({ ...f, count: e.target.value.replace(/\D/g, '') })} />
        {f.type === 'SAYIM' && f.count !== '' && <small className="muted">Fark: {delta > 0 ? '+' : ''}{delta}</small>}
      </div>
      <div className="field"><label htmlFor="a-n">Gerekçe</label><input id="a-n" required value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={f.type === 'IMHA' ? 'SKT geçti, ambalaj hasarlı…' : 'Aylık sayım'} /></div>
      {error && <div className="alert" role="alert">{error}</div>}
      <Foot busy={busy || delta === 0} onClose={onClose} />
    </Dialog>
  );
}

// ── Z-03 Sipariş listesi ──
function Orders({ version, onChanged }: { version: number; onChanged(): void }) {
  const [list, setList] = useState<(StockItemView & { suggested: number })[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.stockOrders().then(setList, (e) => setError(e.message));
  }, [version]);
  const toggle = (id: string) => api.toggleOrdered(id).then(onChanged, (e) => setError(e.message));
  const copy = async () => {
    const text = (list ?? []).filter((i) => !i.orderedAt).map((i) => `${i.name}${i.brand ? ` (${i.brand})` : ''}: ${i.suggested} ${i.unit}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError('Kopyalanamadı.');
    }
  };
  return (
    <div className="glass card">
      <div className="row stock-filters">
        <p className="muted">Minimum seviyede ya da altındaki malzemeler. Önerilen adet minimumun iki katına tamamlar; mal kabulde "sipariş verildi" işareti kalkar.</p>
        <span className="grow" />
        <button className="btn" onClick={copy} disabled={!list?.some((i) => !i.orderedAt)}><ClipboardCopy {...ic} />{copied ? 'Kopyalandı' : 'Listeyi kopyala'}</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="appt-table">
          <thead><tr><th>Malzeme</th><th className="num">Stok</th><th className="num">Minimum</th><th className="num">Önerilen</th><th>Durum</th></tr></thead>
          <tbody>
            {list?.map((i) => (
              <tr key={i.id}>
                <td>{i.name}<small className="muted block">{i.brand ?? ' '}</small></td>
                <td className="num">{i.qty} {i.unit}</td>
                <td className="num">{i.minQty}</td>
                <td className="num">{i.suggested} {i.unit}</td>
                <td>
                  <label className="check"><input type="checkbox" checked={!!i.orderedAt} onChange={() => toggle(i.id)} />{i.orderedAt ? `Sipariş verildi · ${at(i.orderedAt)}` : 'Sipariş verildi'}</label>
                </td>
              </tr>
            ))}
            {list && !list.length && <tr><td colSpan={5} className="muted">Minimum seviyenin altında malzeme yok.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Z-06 Hareketler ve ÜTS izleme ──
function Moves() {
  const [code, setCode] = useState('');
  const [q, setQ] = useState('');
  const [list, setList] = useState<StockMoveView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setList(null);
    api.stockMoves({ code: q || undefined }).then(setList, (e) => setError(e.message));
  }, [q]);
  return (
    <div className="glass card">
      <form className="row stock-filters" onSubmit={(e) => { e.preventDefault(); setQ(code.trim()); }}>
        <SearchInput aria-label="Seri, lot, barkod ya da ÜTS no" placeholder="Seri / lot / barkod / ÜTS no okutun" value={code} onChange={(e) => { setCode(e.target.value); if (!e.target.value) setQ(''); }} />
        <button className="btn"><ScanBarcode {...ic} />İzle</button>
        <small className="muted">{q ? 'Bu kodun girişi ve hangi hastaya kullanıldığı.' : 'Son 300 hareket.'}</small>
      </form>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="appt-table">
          <thead><tr><th>Tarih</th><th>Malzeme</th><th>Lot / seri</th><th>Hareket</th><th className="num">Adet</th><th>Hasta</th><th>Giren</th></tr></thead>
          <tbody>
            {list?.map((m) => (
              <tr key={m.id}>
                <td>{at(m.at)}</td>
                <td>{m.item.name}</td>
                <td>{m.lot ? [m.lot.serialNo, m.lot.lotNo].filter(Boolean).join(' · ') || 'Genel' : '–'}</td>
                <td>{STOCK_MOVE_LABELS[m.type]}{m.note && <small className="muted block">{m.note}</small>}</td>
                <td className="num">{m.qty > 0 ? `+${m.qty}` : m.qty} {m.item.unit}</td>
                <td>{m.patient ? <PatientName id={m.patient.id} name={m.patient.name} tab="seans" /> : <span className="muted">–</span>}</td>
                <td>{m.by}</td>
              </tr>
            ))}
            {list && !list.length && <tr><td colSpan={7} className="muted">{q ? 'Bu koda ait kayıt yok.' : 'Hareket yok.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Z-04 Cihazlar ──
function Devices({ version, onChanged }: { version: number; onChanged(): void }) {
  const [list, setList] = useState<DeviceView[] | null>(null);
  const [edit, setEdit] = useState<DeviceView | 'new' | null>(null);
  const [event, setEvent] = useState<{ d: DeviceView; type: DeviceEventType } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.devices().then(setList, (e) => setError(e.message));
  }, [version]);
  const saved = () => {
    setEdit(null);
    setEvent(null);
    onChanged();
  };
  return (
    <div className="glass card">
      <div className="row stock-filters">
        <p className="muted">Kalibrasyon ve bakım tarihi 14 gün kala ve geçince yönetici ile asistanlara bildirim gider.</p>
        <span className="grow" />
        <button className="btn primary" onClick={() => setEdit('new')}><Plus {...ic} />Yeni cihaz</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="appt-table">
          <thead><tr><th>Cihaz</th><th>Son kalibrasyon</th><th>Sonraki kalibrasyon</th><th>Son bakım</th><th>Sonraki bakım</th><th /></tr></thead>
          <tbody>
            {list?.map((d) => (
              <DeviceRow key={d.id} d={d} open={open === d.id} onToggle={() => setOpen(open === d.id ? null : d.id)} onEdit={() => setEdit(d)} onEvent={(type) => setEvent({ d, type })} />
            ))}
            {list && !list.length && <tr><td colSpan={6} className="muted">Cihaz yok.</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <DeviceForm d={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={saved} />}
      {event && <DeviceEventForm d={event.d} type={event.type} onClose={() => setEvent(null)} onSaved={saved} />}
    </div>
  );
}

function DeviceRow({ d, open, onToggle, onEdit, onEvent }: { d: DeviceView; open: boolean; onToggle(): void; onEdit(): void; onEvent(t: DeviceEventType): void }) {
  const late = d.calibration === 'GECTI' || d.maintenance === 'GECTI';
  return (
    <>
      <tr className={`clickable ${late ? 'late' : ''}`} onClick={onToggle} aria-expanded={open}>
        <td>{d.name}{d.isAutoclave && <span className="badge tiny info">Otoklav</span>}{!d.active && <span className="badge tiny muted">Pasif</span>}<small className="muted block">{[d.kind, d.serialNo && `SN ${d.serialNo}`].filter(Boolean).join(' · ') || ' '}</small></td>
        <td>{day(d.lastCalibration)}</td>
        <td>{d.calibrationMonths || d.nextCalibration ? <Due s={d.calibration} date={d.nextCalibration} /> : <span className="muted">İzlenmiyor</span>}</td>
        <td>{day(d.lastMaintenance)}</td>
        <td>{d.maintenanceMonths || d.nextMaintenance ? <Due s={d.maintenance} date={d.nextMaintenance} /> : <span className="muted">İzlenmiyor</span>}</td>
        <td className="row end" onClick={(e) => e.stopPropagation()}>
          <button className="btn small" onClick={() => onEvent('KALIBRASYON')}>Kalibrasyon yapıldı</button>
          <button className="btn small" onClick={() => onEvent('BAKIM')}>Bakım yapıldı</button>
          <button className="btn small" onClick={onEdit}>Düzenle</button>
        </td>
      </tr>
      {open && (
        <tr className="stock-lots">
          <td colSpan={6}>
            {d.events.length ? (
              <ul>{d.events.map((e) => <li key={e.id}><span>{day(e.date)}</span><span>{DEVICE_EVENT_LABELS[e.type]}</span><span>{e.note ?? ''}</span><small className="muted">{e.by}</small></li>)}</ul>
            ) : <span className="muted">Kayıt yok.</span>}
          </td>
        </tr>
      )}
    </>
  );
}

function DeviceForm({ d, onClose, onSaved }: { d: DeviceView | null; onClose(): void; onSaved(): void }) {
  const [f, setF] = useState({
    name: d?.name ?? '', kind: d?.kind ?? '', serialNo: d?.serialNo ?? '', isAutoclave: d?.isAutoclave ?? false,
    calibrationMonths: d?.calibrationMonths ? String(d.calibrationMonths) : '', nextCalibration: d?.nextCalibration ?? '',
    maintenanceMonths: d?.maintenanceMonths ? String(d.maintenanceMonths) : '', nextMaintenance: d?.nextMaintenance ?? '', note: d?.note ?? '', active: d?.active ?? true,
  });
  const n = (s: string) => (s ? Number(s) : null);
  const { submit, error, busy } = useSubmit(
    () => api.saveDevice({ ...f, kind: f.kind || null, serialNo: f.serialNo || null, calibrationMonths: n(f.calibrationMonths), maintenanceMonths: n(f.maintenanceMonths), nextCalibration: f.nextCalibration || null, nextMaintenance: f.nextMaintenance || null, note: f.note || null }, d?.id),
    onSaved,
  );
  const digits = (k: 'calibrationMonths' | 'maintenanceMonths') => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '') });
  return (
    <Dialog title={d ? 'Cihaz' : 'Yeni cihaz'} onClose={onClose} onSubmit={submit} wide>
      <div className="stock-grid">
        <div className="field full"><label htmlFor="d-n">Cihaz adı</label><input id="d-n" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field"><label htmlFor="d-k">Tür</label><input id="d-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} /></div>
        <div className="field"><label htmlFor="d-s">Seri no</label><input id="d-s" value={f.serialNo} onChange={(e) => setF({ ...f, serialNo: e.target.value })} /></div>
        <div className="field"><label htmlFor="d-cm">Kalibrasyon periyodu (ay)</label><input id="d-cm" inputMode="numeric" value={f.calibrationMonths} onChange={digits('calibrationMonths')} placeholder="12" /></div>
        <div className="field"><label htmlFor="d-cn">Sonraki kalibrasyon</label><DateInput id="d-cn" value={f.nextCalibration} onChange={(e) => setF({ ...f, nextCalibration: e.target.value })} /></div>
        <div className="field"><label htmlFor="d-mm">Bakım periyodu (ay)</label><input id="d-mm" inputMode="numeric" value={f.maintenanceMonths} onChange={digits('maintenanceMonths')} placeholder="6" /></div>
        <div className="field"><label htmlFor="d-mn">Sonraki bakım</label><DateInput id="d-mn" value={f.nextMaintenance} onChange={(e) => setF({ ...f, nextMaintenance: e.target.value })} /></div>
        <label className="check full"><input type="checkbox" checked={f.isAutoclave} onChange={(e) => setF({ ...f, isAutoclave: e.target.checked })} />Otoklav (çevrim kaydı girilir)</label>
        <div className="field full"><label htmlFor="d-no">Not (servis firması, telefon)</label><input id="d-no" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        {d && <label className="check full"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Aktif</label>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <Foot busy={busy} onClose={onClose} />
    </Dialog>
  );
}

function DeviceEventForm({ d, type, onClose, onSaved }: { d: DeviceView; type: DeviceEventType; onClose(): void; onSaved(): void }) {
  const [date, setDate] = useState(clinicDate());
  const [note, setNote] = useState('');
  const months = type === 'KALIBRASYON' ? d.calibrationMonths : d.maintenanceMonths;
  const { submit, error, busy } = useSubmit(() => api.addDeviceEvent(d.id, { type, date, note: note || null }), onSaved);
  return (
    <Dialog title={`${DEVICE_EVENT_LABELS[type]} · ${d.name}`} onClose={onClose} onSubmit={submit}>
      <div className="field"><label htmlFor="e-d">Yapıldığı tarih</label><DateInput id="e-d" required max={clinicDate()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <div className="field"><label htmlFor="e-n">Not (firma, sertifika no)</label><input id="e-n" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <p className="muted">{months ? `Sonraki tarih ${months} ay sonrasına ayarlanır.` : 'Periyot tanımlı değil; sonraki tarihi cihaz kartından girin.'}</p>
      {error && <div className="alert" role="alert">{error}</div>}
      <Foot busy={busy} onClose={onClose} />
    </Dialog>
  );
}

// ── Z-05 Otoklav çevrimleri ──
function Cycles({ version, onChanged }: { version: number; onChanged(): void }) {
  const [from, setFrom] = useState(addDays(clinicDate(), -30));
  const [to, setTo] = useState(clinicDate());
  const [list, setList] = useState<AutoclaveCycleView[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.autoclaveCycles({ from, to }).then(setList, (e) => setError(e.message));
  }, [from, to, version]);
  const show = async (id: string) => {
    const w = window.open('', '_blank');
    try {
      const url = URL.createObjectURL(await api.receiptBlob(id));
      if (w) w.location.href = url;
    } catch (e) {
      w?.close();
      setError((e as Error).message);
    }
  };
  return (
    <div className="glass card">
      <div className="row stock-filters">
        <DateInput aria-label="Başlangıç" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <DateInput aria-label="Bitiş" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        <span className="grow" />
        <button className="btn primary" onClick={() => setAdding(true)}><Plus {...ic} />Çevrim kaydı</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="appt-table">
          <thead><tr><th>Tarih</th><th>Otoklav</th><th>Çevrim</th><th>Program</th><th>Setler</th><th>Sonuç</th><th>Fiş</th><th>Giren</th></tr></thead>
          <tbody>
            {list?.map((c) => (
              <tr key={c.id} className={c.result === 'BASARISIZ' ? 'late' : ''}>
                <td>{day(c.date)}</td>
                <td>{c.device.name}</td>
                <td className="num">#{c.cycleNo}</td>
                <td>{[c.program, c.temperatureC && `${c.temperatureC} °C`, c.minutes && `${c.minutes} dk`].filter(Boolean).join(' · ') || '–'}</td>
                <td>{c.sets ?? '–'}{c.note && <small className="muted block">{c.note}</small>}</td>
                <td>{c.result === 'BASARILI' ? <span className="badge tiny ok">Başarılı</span> : <span className="badge tiny warn">Başarısız</span>}</td>
                <td>{c.hasReceipt ? <button className="btn small" onClick={() => show(c.id)}>Göster</button> : <span className="muted">–</span>}</td>
                <td>{c.by}</td>
              </tr>
            ))}
            {list && !list.length && <tr><td colSpan={8} className="muted">Bu aralıkta çevrim kaydı yok.</td></tr>}
          </tbody>
        </table>
      </div>
      {adding && <CycleForm onClose={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged(); }} />}
    </div>
  );
}

function CycleForm({ onClose, onSaved }: { onClose(): void; onSaved(): void }) {
  const [autoclaves, setAutoclaves] = useState<DeviceView[]>([]);
  const [f, setF] = useState({ deviceId: '', date: clinicDate(), cycleNo: '', program: '134 °C', temperatureC: '134', minutes: '', result: 'BASARILI' as CycleResult, sets: '', note: '' });
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    api.devices().then((d) => {
      const a = d.filter((x) => x.isAutoclave && x.active);
      setAutoclaves(a);
      if (a[0]) setF((p) => ({ ...p, deviceId: p.deviceId || a[0].id }));
    }, () => {});
  }, []);
  const n = (s: string) => (s ? Number(s) : null);
  const { submit, error, busy } = useSubmit(
    () => api.addAutoclaveCycle({ ...f, temperatureC: n(f.temperatureC), minutes: n(f.minutes), program: f.program || null, sets: f.sets || null, note: f.note || null }, file),
    onSaved,
  );
  return (
    <Dialog title="Otoklav çevrim kaydı" onClose={onClose} onSubmit={submit} wide>
      {!autoclaves.length && <div className="alert">Önce Cihazlar bölümünde bir otoklav tanımlayın.</div>}
      <div className="stock-grid">
        <div className="field">
          <label htmlFor="c-d">Otoklav</label>
          <Select id="c-d" required value={f.deviceId} onChange={(e) => setF({ ...f, deviceId: e.target.value })}>
            {autoclaves.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </div>
        <div className="field"><label htmlFor="c-t">Tarih</label><DateInput id="c-t" required max={clinicDate()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="field"><label htmlFor="c-n">Çevrim no (fişteki)</label><input id="c-n" required value={f.cycleNo} onChange={(e) => setF({ ...f, cycleNo: e.target.value })} /></div>
        <div className="field"><label htmlFor="c-p">Program</label><input id="c-p" value={f.program} onChange={(e) => setF({ ...f, program: e.target.value })} /></div>
        <div className="field"><label htmlFor="c-tc">Sıcaklık (°C)</label><input id="c-tc" inputMode="numeric" value={f.temperatureC} onChange={(e) => setF({ ...f, temperatureC: e.target.value.replace(/\D/g, '') })} /></div>
        <div className="field"><label htmlFor="c-m">Süre (dk)</label><input id="c-m" inputMode="numeric" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value.replace(/\D/g, '') })} /></div>
        <div className="field full"><label htmlFor="c-s">Setler / paketler</label><input id="c-s" value={f.sets} onChange={(e) => setF({ ...f, sets: e.target.value })} placeholder="Cerrahi set 1, Kanal seti 2…" /></div>
        <div className="field full">
          <span className="label">Sonuç</span>
          <div className="seg" role="group" aria-label="Sonuç">
            {CYCLE_RESULTS.map((r) => <button type="button" key={r} aria-pressed={f.result === r} onClick={() => setF({ ...f, result: r })}>{r === 'BASARILI' ? 'Başarılı' : 'Başarısız'}</button>)}
          </div>
        </div>
        <div className="field full">
          <label htmlFor="c-f"><Camera size={12} strokeWidth={1.5} /> Fiş fotoğrafı</label>
          <input id="c-f" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <div className="field full"><label htmlFor="c-no">Not</label><input id="c-no" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      </div>
      {f.result === 'BASARISIZ' && <p className="muted">Başarısız çevrim yönetici ve asistanlara bildirilir; setleri yeniden steril edin.</p>}
      {error && <div className="alert" role="alert">{error}</div>}
      <Foot busy={busy || !autoclaves.length} onClose={onClose} />
    </Dialog>
  );
}
