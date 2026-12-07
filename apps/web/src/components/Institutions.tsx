import { Portal } from './Portal';
import type { InstitutionView } from '@dentclub/shared';
import { Lock, Pencil, Plus, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useSession } from '../session';

/** Anlaşmalı kurum / sigorta tanımları. Gizli: yalnız kurum:oku yetkisi görür. */
export function Institutions() {
  const { can } = useSession();
  const [list, setList] = useState<InstitutionView[] | null>(null);
  const [edit, setEdit] = useState<InstitutionView | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => api.institutions().then(setList, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="glass card">
      <div className="card-head">
        <div>
          <h2>Anlaşmalı kurumlar</h2>
          <span className="muted"><Lock size={12} strokeWidth={1.75} aria-hidden="true" /> Gizli bilgi: asistan ve diğer hekimler göremez.</span>
        </div>
        {can('ayar:yonet') && <button className="btn small" onClick={() => setEdit('new')}><Plus size={14} strokeWidth={1.5} />Kurum ekle</button>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <ul className="inst-list">
        {list?.map((k) => (
          <li key={k.id} className={k.active ? '' : 'off'}>
            <div>
              <strong>{k.name}</strong>
              <small className="muted block">{k.note ?? 'Not yok'}</small>
            </div>
            <span className="muted num">{k.patientCount} hasta</span>
            <span className={`badge tiny ${k.active ? 'ok' : ''}`}>{k.active ? 'Aktif' : 'Pasif'}</span>
            {can('ayar:yonet') && (
              <button className="icon-btn small plain" onClick={() => setEdit(k)} aria-label={`${k.name} düzenle`}><Pencil size={14} strokeWidth={1.5} /></button>
            )}
          </li>
        ))}
      </ul>
      {list && !list.length && <p className="muted">Henüz kurum tanımlanmadı.</p>}
      {edit && (
        <InstitutionDialog
          initial={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function InstitutionDialog({ initial, onClose, onSaved }: { initial: InstitutionView | null; onClose(): void; onSaved(): void }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [active, setActive] = useState(initial?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.saveInstitution({ name, note, active }, initial?.id);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.fields[0]?.message ?? err.message : 'Kaydedilemedi.');
      setBusy(false);
    }
  }

  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog narrow" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="in-title">
          <header>
            <h2 id="in-title">{initial ? 'Kurumu düzenle' : 'Yeni kurum'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="field">
            <label htmlFor="in-name">Kurum adı</label>
            <input id="in-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="in-note">Anlaşma notu (indirim, kapsam)</label>
            <textarea id="in-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          </div>
          <label className="check inline">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>Anlaşma aktif (yeni hastalara seçilebilir)</span>
          </label>
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}
