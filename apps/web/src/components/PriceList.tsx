import { Portal } from './Portal';
import { formatTRY, type PriceItem } from '@dentclub/shared';
import { Pencil, Plus, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import './plans.css';

/** Ayarlar > Fiyat listesi (yalnız yönetici hekim). Plandaki fiyatlar buradan kopyalanır. */
export function PriceList() {
  const [list, setList] = useState<PriceItem[] | null>(null);
  const [edit, setEdit] = useState<PriceItem | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.priceList(true).then(setList, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  return (
    <div className="glass card">
      <div className="card-head">
        <div>
          <h2>Fiyat listesi</h2>
          <span className="muted">Planlara buradan kopyalanır. Değişiklik yalnız yeni planları etkiler; verilmiş teklifler eski fiyatla kalır.</span>
        </div>
        <button className="btn primary small" onClick={() => setEdit('new')}><Plus size={14} strokeWidth={1.5} />İşlem ekle</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="appt-table price-table">
          <thead><tr><th>İşlem</th><th>Kategori</th><th>Birim</th><th>Fiyat</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {list?.map((p) => (
              <tr key={p.id}>
                <td><strong>{p.name}</strong></td>
                <td>{p.category}</td>
                <td className="muted">{p.perTooth ? 'Diş başına' : 'Tek kalem'}</td>
                <td className="num">{formatTRY(p.priceKurus)}</td>
                <td><span className={`badge tiny ${p.active ? 'ok' : 'warn'}`}>{p.active ? 'Aktif' : 'Pasif'}</span></td>
                <td><button className="icon-btn small plain" onClick={() => setEdit(p)} aria-label={`${p.name} düzenle`}><Pencil size={14} strokeWidth={1.5} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list && !list.length && <p className="muted">Henüz işlem tanımlanmadı.</p>}
      {edit && <PriceDialog initial={edit === 'new' ? null : edit} cats={[...new Set(list?.map((p) => p.category))]} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function PriceDialog({ initial, cats, onClose, onSaved }: { initial: PriceItem | null; cats: string[]; onClose(): void; onSaved(): void }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [price, setPrice] = useState(initial ? String(initial.priceKurus / 100) : '');
  const [perTooth, setPerTooth] = useState(initial?.perTooth ?? true);
  const [active, setActive] = useState(initial?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const kurus = Math.round(Number(price.replace(',', '.')) * 100);
    if (!price || Number.isNaN(kurus)) return setError('Fiyat girin.');
    setBusy(true);
    try {
      await api.savePriceItem({ name, category, priceKurus: kurus, perTooth, active }, initial?.id);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.fields[0]?.message ?? err.message : 'Kaydedilemedi.');
      setBusy(false);
    }
  }
  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog narrow" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="pr-title">
          <header>
            <h2 id="pr-title">{initial ? 'İşlemi düzenle' : 'Yeni işlem'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="field"><label htmlFor="pr-name">İşlem adı</label><input id="pr-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="grid2 tight">
            <div className="field">
              <label htmlFor="pr-cat">Kategori</label>
              <input id="pr-cat" list="pr-cats" value={category} onChange={(e) => setCategory(e.target.value)} />
              <datalist id="pr-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <div className="field"><label htmlFor="pr-price">Fiyat (TL)</label><input id="pr-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          </div>
          <label className="check inline"><input type="checkbox" checked={perTooth} onChange={(e) => setPerTooth(e.target.checked)} /><span>Diş başına (planda diş numarası istenir)</span></label>
          <label className="check inline"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>Aktif (yeni planlarda seçilebilir)</span></label>
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}
