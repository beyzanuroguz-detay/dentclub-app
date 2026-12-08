import { PATIENT_VISIT_LABELS, type PatientPage, type PatientVisitState } from '@dentclub/shared';
import { ChevronLeft, ChevronRight, Plus, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type PatientListQuery } from '../api';
import { AlertChip } from '../components/Anamnesis';
import { Institutions } from '../components/Institutions';
import { PatientName } from '../components/PatientName';
import { SearchInput } from '../components/ui';
import { age, maskTc, phone, shortDay } from '../format';
import { openPatient } from '../patientRoute';
import { useSession } from '../session';
import './patients.css';

export const VISIT_CLASS: Record<PatientVisitState, string> = {
  YOK: '',
  BEKLENIYOR: 'st-PLANLANDI',
  BEKLIYOR: 'st-GELDI',
  ODADA: 'st-ODADA',
  CIKTI: 'st-TAMAMLANDI',
};

export function VisitBadge({ state }: { state: PatientVisitState }) {
  if (state === 'YOK') return <span className="muted">—</span>;
  return <span className={`status ${VISIT_CLASS[state]}`}>{PATIENT_VISIT_LABELS[state]}</span>;
}

const FILTERS: { id: PatientListQuery['filter']; label: string }[] = [
  { id: 'hepsi', label: 'Tümü' },
  { id: 'bugun', label: 'Bugün gelenler' },
  { id: 'kvkk-eksik', label: 'KVKK onayı eksik' },
];

const pName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
const pInitials = (p: { firstName: string; lastName: string }) => (p.firstName[0] + p.lastName[0]).toLocaleUpperCase('tr');

interface Props {
  onNew(): void;
  version: number;
}

export function Patients({ onNew, version }: Props) {
  const { can } = useSession();
  const [tab, setTab] = useState<'hastalar' | 'kurumlar'>('hastalar');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<PatientListQuery['filter']>('hepsi');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PatientPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setPage(1), [q, filter]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api.listPatients({ q, page, filter, pageSize: 12 }).then(
        (d) => live && (setData(d), setError(null)),
        (e) => live && setError(e.message),
      );
    }, q ? 250 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, filter, page, version]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="page patients">
      <header className="page-head">
        <div>
          <h1>Hastalar</h1>
          <p className="muted">{data ? `${data.total} kayıt` : 'Yükleniyor…'}</p>
        </div>
        <div className="row">
          {can('kurum:oku') && (
            <div className="seg" role="group" aria-label="Bölüm">
              <button aria-pressed={tab === 'hastalar'} onClick={() => setTab('hastalar')}>Hastalar</button>
              <button aria-pressed={tab === 'kurumlar'} onClick={() => setTab('kurumlar')}>Kurumlar</button>
            </div>
          )}
          {can('hasta:yaz') && tab === 'hastalar' && (
            <button className="btn primary" onClick={onNew}><Plus size={16} strokeWidth={1.5} />Yeni hasta</button>
          )}
        </div>
      </header>

      {tab === 'kurumlar' ? (
        <Institutions />
      ) : (
        <div className="glass card">
          <div className="list-tools">
            <div className="field search">
              <label htmlFor="pq" className="sr-only">Hasta ara</label>
              <SearchInput id="pq" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ad, soyad, telefon, TC ya da pasaport" autoComplete="off" />
            </div>
            <div className="seg" role="group" aria-label="Filtre">
              {FILTERS.map((f) => (
                <button key={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>
              ))}
            </div>
          </div>

          {error && <div className="alert" role="alert">{error}</div>}

          <div className="table-wrap">
            <table className="appt-table patient-table">
              <thead>
                <tr>
                  <th>Hasta</th>
                  <th>Telefon</th>
                  <th>Yaş</th>
                  <th>Son ziyaret</th>
                  <th>Sıradaki randevu</th>
                  <th>Bugün</th>
                  <th>KVKK</th>
                </tr>
              </thead>
              <tbody>
                {data?.items.map((p) => (
                  <tr key={p.id} onClick={() => openPatient(p.id)} className="clickable">
                    <td>
                      <span className="who">
                        <span className="avatar patient-av" aria-hidden="true">{pInitials(p)}</span>
                        <span>
                          <PatientName id={p.id} name={pName(p)} />
                          <small className="muted block">{maskTc(p.nationalId) ?? 'Yabancı uyruklu'}</small>
                        </span>
                      </span>
                      <AlertChip alerts={p.alerts} />
                      {p.noShowCount >= 2 && <span className="badge warn tiny">{p.noShowCount} kez gelmedi</span>}
                    </td>
                    <td className="num">{phone(p.phone)}</td>
                    <td className="num">{age(p.birthDate) ?? '—'}</td>
                    <td>{p.lastVisit ? shortDay(p.lastVisit) : <span className="muted">—</span>}</td>
                    <td>{p.nextVisit ? shortDay(p.nextVisit) : <span className="muted">—</span>}</td>
                    <td><VisitBadge state={p.visitState} /></td>
                    <td>
                      {p.kvkk ? (
                        <span className="badge ok tiny"><ShieldCheck size={13} strokeWidth={1.75} />Onaylı</span>
                      ) : (
                        <span className="badge warn tiny"><ShieldAlert size={13} strokeWidth={1.75} />Eksik</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data && !data.items.length && (
              <p className="empty muted">{q ? `“${q}” ile eşleşen hasta yok.` : 'Bu filtrede hasta yok.'}</p>
            )}
          </div>

          {pages > 1 && (
            <nav className="pager" aria-label="Sayfalar">
              <button className="icon-btn small" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Önceki sayfa"><ChevronLeft size={16} strokeWidth={1.5} /></button>
              <span className="muted">{page} / {pages}</span>
              <button className="icon-btn small" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Sonraki sayfa"><ChevronRight size={16} strokeWidth={1.5} /></button>
            </nav>
          )}
        </div>
      )}
    </section>
  );
}
