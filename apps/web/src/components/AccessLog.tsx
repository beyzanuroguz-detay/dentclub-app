import { DateInput, Select } from './ui';
import { PatientName } from './PatientName';
import { ACCESS_LOG_AREAS, accessActionLabel, type AccessLogPage, type AccessLogQuery, type StaffUser } from '@dentclub/shared';
import { ChevronLeft, ChevronRight, ListFilter } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';

const fmt = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });

/** Ayarlar > Erişim logu (X-04, KVKK): hasta kaydına kim, ne zaman, ne yaptı. Yalnız log:oku. */
export function AccessLog() {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [q, setQ] = useState<AccessLogQuery>({ page: 1 });
  const [text, setText] = useState('');
  const [data, setData] = useState<AccessLogPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.users().then(setUsers, () => {});
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setQ((x) => (x.q === (text.trim() || undefined) ? x : { ...x, q: text.trim() || undefined, page: 1 })), 350);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    setError(null);
    api.accessLogs(q).then(setData, (e) => setError(e.message));
  }, [q]);

  const set = (patch: Partial<AccessLogQuery>) => setQ((x) => ({ ...x, ...patch, page: 1 }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="glass card">
      <div className="card-head">
        <div>
          <h2>Erişim logu</h2>
          <span className="muted">Hasta verisine dokunan her işlem kaydedilir (KVKK). Kayıtlar silinemez; bu ekranı açmak da loglanır.</span>
        </div>
      </div>
      <div className="log-filters">
        <div className="field"><label htmlFor="al-q">Hasta</label><input id="al-q" placeholder="Ad soyad" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <div className="field">
          <label htmlFor="al-u">Kullanıcı</label>
          <Select id="al-u" value={q.userId ?? ''} onChange={(e) => set({ userId: e.target.value || undefined })}>
            <option value="">Tümü</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
          </Select>
        </div>
        <div className="field">
          <label htmlFor="al-a">İşlem alanı</label>
          <Select id="al-a" value={q.action ?? ''} onChange={(e) => set({ action: e.target.value || undefined })}>
            <option value="">Tümü</option>
            {ACCESS_LOG_AREAS.map((a) => <option key={a} value={a}>{accessActionLabel(`${a}:`).replace(' ·', '')}</option>)}
          </Select>
        </div>
        <div className="field"><label htmlFor="al-f">Başlangıç</label><DateInput id="al-f" value={q.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} /></div>
        <div className="field"><label htmlFor="al-t">Bitiş</label><DateInput id="al-t" value={q.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} /></div>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="appt-table log-table">
          <thead><tr><th>Zaman</th><th>Kullanıcı</th><th>Hasta</th><th>İşlem</th><th>Ayrıntı</th></tr></thead>
          <tbody>
            {data?.items.map((l) => (
              <tr key={l.id}>
                <td className="num">{fmt.format(new Date(l.at))}</td>
                <td>{l.user?.name ?? <span className="muted">—</span>}</td>
                <td>{l.patient ? <span className="who"><PatientName id={l.patient.id} name={l.patient.name} /><button className="icon-btn small plain" onClick={() => set({ patientId: l.patient!.id })} aria-label={`Yalnız ${l.patient.name} kayıtları`} title="Yalnız bu hastanın kayıtları"><ListFilter size={14} strokeWidth={1.25} /></button></span> : <span className="muted">—</span>}</td>
                <td>{accessActionLabel(l.action)}</td>
                <td className="muted">{l.detail ?? ''}</td>
              </tr>
            ))}
            {data && !data.items.length && <tr><td colSpan={5} className="muted">Bu filtrede kayıt yok.</td></tr>}
          </tbody>
        </table>
      </div>
      <footer className="row log-foot">
        <span className="muted">{data ? `${data.total} kayıt` : 'Yükleniyor…'}{q.patientId && <> · tek hasta <button className="link" onClick={() => set({ patientId: undefined })}>filtreyi kaldır</button></>}</span>
        <span className="row">
          <button className="icon-btn small" disabled={(q.page ?? 1) <= 1} onClick={() => setQ((x) => ({ ...x, page: (x.page ?? 1) - 1 }))} aria-label="Önceki sayfa"><ChevronLeft size={14} strokeWidth={1.5} /></button>
          <span className="num">{q.page ?? 1} / {pages}</span>
          <button className="icon-btn small" disabled={(q.page ?? 1) >= pages} onClick={() => setQ((x) => ({ ...x, page: (x.page ?? 1) + 1 }))} aria-label="Sonraki sayfa"><ChevronRight size={14} strokeWidth={1.5} /></button>
        </span>
      </footer>
    </div>
  );
}
