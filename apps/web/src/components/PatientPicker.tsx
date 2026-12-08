import type { PatientSummary } from '@dentclub/shared';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { phone } from '../format';
import { Portal } from './Portal';
import { SearchInput } from './ui';

/** Hızlı işlem: hasta seçtirir (ödeme al, reçete yaz). */
export function PatientPicker({ title, onPick, onClose }: { title: string; onPick(p: PatientSummary): void; onClose(): void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<PatientSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  useEffect(() => {
    if (q.trim().length < 2) return setList(null);
    let live = true;
    const t = setTimeout(() => api.searchPatients(q.trim()).then((r) => live && setList(r), (e) => live && setError(e.message)), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="dialog narrow" role="dialog" aria-modal="true" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button type="button" className="icon-btn small plain" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.25} /></button>
          </header>
          <SearchInput autoFocus aria-label="Hasta ara" placeholder="Ad, soyad ya da telefon" value={q} onChange={(e) => setQ(e.target.value)} />
          {error && <div className="alert" role="alert">{error}</div>}
          {list && !list.length && <p className="muted">Eşleşen hasta yok.</p>}
          {!!list?.length && (
            <ul className="results">
              {list.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onPick(p)}>
                    <span>{p.firstName} {p.lastName}</span>
                    <small>{phone(p.phone)}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Portal>
  );
}
