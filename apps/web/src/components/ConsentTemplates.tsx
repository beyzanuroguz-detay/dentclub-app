import type { ConsentKind, ConsentTemplate, PriceItem } from '@dentclub/shared';
import { Pencil, Plus, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Portal } from './Portal';
import './consents.css';

/** Ayarlar > Onam şablonları. Metin değişince sürüm artar; imzalı onamlar eski metni korur. */
export function ConsentTemplates() {
  const [list, setList] = useState<ConsentTemplate[] | null>(null);
  const [prices, setPrices] = useState<PriceItem[]>([]);
  const [edit, setEdit] = useState<ConsentTemplate | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.consentTemplates(true).then(setList, (e) => setError(e.message));
  useEffect(() => {
    load();
    api.priceList(true).then(setPrices, () => {});
  }, []);
  const nameOf = (id: string) => prices.find((p) => p.id === id)?.name;
  return (
    <div className="glass card">
      <div className="card-head">
        <div>
          <h2>Onam şablonları</h2>
          <span className="muted">Genel onam (TDB) her hastadan bir kez; işlem onamı bağlı işlem planlandığında istenir. Örnek metinleri kliniğin onaylı metniyle değiştirin.</span>
        </div>
        <button className="btn primary small" onClick={() => setEdit('new')}><Plus size={14} strokeWidth={1.5} />Şablon ekle</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <ul className="tpl-list">
        {list?.map((t) => (
          <li key={t.id}>
            <div>
              <strong>{t.title}</strong> <span className="muted small">sürüm {t.version}</span>
              <small className="muted block">{t.kind === 'GENEL' ? 'Genel onam' : `İşlem onamı · ${t.priceItemIds.map(nameOf).filter(Boolean).join(', ') || 'bağlı işlem yok'}`}</small>
            </div>
            <span className={`badge tiny ${t.active ? 'ok' : 'warn'}`}>{t.active ? 'Aktif' : 'Pasif'}</span>
            <button className="icon-btn small plain" onClick={() => setEdit(t)} aria-label={`${t.title} düzenle`}><Pencil size={14} strokeWidth={1.5} /></button>
          </li>
        ))}
      </ul>
      {edit && <TemplateDialog initial={edit === 'new' ? null : edit} prices={prices} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function TemplateDialog({ initial, prices, onClose, onSaved }: { initial: ConsentTemplate | null; prices: PriceItem[]; onClose(): void; onSaved(): void }) {
  const [kind, setKind] = useState<ConsentKind>(initial?.kind ?? 'ISLEM');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [aftercare, setAftercare] = useState(initial?.aftercare ?? '');
  const [ids, setIds] = useState<string[]>(initial?.priceItemIds ?? []);
  const [active, setActive] = useState(initial?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.saveConsentTemplate({ kind, title, body, aftercare: aftercare || null, priceItemIds: kind === 'ISLEM' ? ids : [], active }, initial?.id);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.fields[0]?.message ?? err.message : 'Kaydedilemedi.');
      setBusy(false);
    }
  }
  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog sheet-panel" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="ct-title">
          <header>
            <h2 id="ct-title">{initial ? 'Şablonu düzenle' : 'Yeni onam şablonu'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {initial && <p className="muted small">Metni değiştirirseniz sürüm {initial.version + 1} olur. Daha önce imzalanan onamlar imzalandıkları metni korur.</p>}
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="seg" role="group" aria-label="Tür">
            <button type="button" aria-pressed={kind === 'GENEL'} onClick={() => setKind('GENEL')}>Genel onam</button>
            <button type="button" aria-pressed={kind === 'ISLEM'} onClick={() => setKind('ISLEM')}>İşlem onamı</button>
          </div>
          <div className="field"><label htmlFor="ct-t">Başlık</label><input id="ct-t" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="field"><label htmlFor="ct-b">Onam metni</label><textarea id="ct-b" className="long" value={body} onChange={(e) => setBody(e.target.value)} /></div>
          {kind === 'ISLEM' && (
            <fieldset className="field">
              <legend>Bu onamı gerektiren işlemler</legend>
              <div className="price-picks">
                {prices.map((p) => (
                  <label key={p.id} className="check inline">
                    <input type="checkbox" checked={ids.includes(p.id)} onChange={(e) => setIds((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)))} />
                    <span>{p.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="field">
            <label htmlFor="ct-a">İşlem sonrası bilgilendirme (hastaya verilir, fiyat içermez)</label>
            <textarea id="ct-a" rows={4} value={aftercare} onChange={(e) => setAftercare(e.target.value)} />
          </div>
          <label className="check inline"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>Aktif</span></label>
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}
