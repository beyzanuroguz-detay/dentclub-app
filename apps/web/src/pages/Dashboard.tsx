import { Select } from '../components/ui';
import {
  APPOINTMENT_STATUS_LABELS,
  type AppointmentStatus,
  type AppointmentView,
  type DashboardToday,
  type MetaView,
} from '@dentclub/shared';
import { CalendarDays, FileText, Filter, Plus, UserPlus, Wallet } from 'lucide-react';
import { LabAlerts } from './Lab';
import { PaymentAlerts } from '../components/Payments';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { AlertChip } from '../components/Anamnesis';
import { PatientName } from '../components/PatientName';
import { PatientPicker } from '../components/PatientPicker';
import { openPatient } from '../patientRoute';
import { Avatar } from '../components/Avatar';
import { Reports } from '../components/Reports';
import { Ring } from '../components/Ring';
import { hm, longDay } from '../format';
import { useSession } from '../session';
import './dashboard.css';

/** Satırdan tek dokunuşla yapılan durum değişiklikleri. */
const QUICK: Partial<Record<AppointmentStatus, { to: AppointmentStatus; label: string; danger?: boolean }[]>> = {
  PLANLANDI: [{ to: 'GELDI', label: 'Geldi' }, { to: 'GELMEDI', label: 'Gelmedi', danger: true }],
  ONAYLANDI: [{ to: 'GELDI', label: 'Geldi' }, { to: 'GELMEDI', label: 'Gelmedi', danger: true }],
  GELDI: [{ to: 'ODADA', label: 'Odaya al' }],
  ODADA: [{ to: 'TAMAMLANDI', label: 'Tamamlandı' }],
};

function greeting(d = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', hour12: false }).format(d));
  if (h >= 5 && h < 12) return 'Günaydın';
  if (h >= 12 && h < 18) return 'İyi günler';
  return 'İyi akşamlar';
}

interface Props {
  meta: MetaView | null;
  toneOf(doctorId: string): number | null;
  onNew(): void;
  onNewPatient(): void;
  /** Değişince veriler yeniden yüklenir. */
  version: number;
}

export function Dashboard({ meta, toneOf, onNew, onNewPatient, version }: Props) {
  const { user, can } = useSession();
  const [data, setData] = useState<DashboardToday | null>(null);
  const [list, setList] = useState<AppointmentView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pick, setPick] = useState<'odeme' | 'recete' | null>(null);
  const [doctor, setDoctor] = useState('');

  const load = useCallback(() => {
    api.today().then((d) => {
      setData(d);
      return api.listDay(d.date).then(setList);
    }, (e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load, version]);

  async function move(id: string, status: AppointmentStatus) {
    setBusy(id);
    try {
      await api.changeStatus(id, status);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const rows = useMemo(() => list.filter((a) => !doctor || a.doctor.id === doctor), [list, doctor]);
  const c = data?.counts;
  const donePct = c && c.total ? Math.round((c.TAMAMLANDI / c.total) * 100) : 0;
  const write = can('randevu:yaz');
  const busyPatient = (u: DashboardToday['units'][number]) => list.find((a) => a.unit?.id === u.id && a.patient.name === u.busyWith)?.patient.id;

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>{greeting()}, {user?.fullName}</h1>
          <p>
            {data ? longDay(data.date) : ' '}
            {c && ` · Bugün ${c.total} randevu var${data!.waiting.length ? `, ${data!.waiting.length} hasta bekleme salonunda` : ''}.`}
          </p>
        </div>
        <div className="row">
          {write && <button className="btn primary" onClick={onNew}><Plus size={16} strokeWidth={1.25} />Randevu ekle</button>}
          {can('hasta:yaz') && <button className="btn" onClick={onNewPatient}><UserPlus size={16} strokeWidth={1.25} />Hasta kaydı</button>}
          {can('odeme:yaz') && <button className="btn" onClick={() => setPick('odeme')}><Wallet size={16} strokeWidth={1.25} />Ödeme al</button>}
          {can('recete:yaz') && <button className="btn" onClick={() => setPick('recete')}><FileText size={16} strokeWidth={1.25} />Reçete yaz</button>}
          <a className="btn" href="#takvim"><CalendarDays size={16} strokeWidth={1.25} />Takvim</a>
        </div>
      </header>

      {error && <div className="alert" role="alert">{error}</div>}
      {can('lab:yaz') && <LabAlerts />}
      {can('odeme:oku') && <PaymentAlerts />}

      <div className="kpis stagger">
        <article className="glass card kpi-card">
          <span>Bugünkü randevular</span>
          <b className="accent">{c ? c.total : '–'}</b>
          <small>{c ? `${c.PLANLANDI + c.ONAYLANDI} randevu sırada` : ' '}</small>
        </article>
        <article className="glass card kpi-card">
          <span>Bekleme salonu</span>
          <div className="kpi-line"><b>{c ? c.GELDI : '–'}</b>{c && c.ODADA > 0 && <span className="badge tiny">{c.ODADA} hasta odada</span>}</div>
          <small>{data?.waiting[0] ? <>Sıradaki: <PatientName id={data.waiting[0].patient.id} name={data.waiting[0].patient.name} /></> : 'Bekleyen hasta yok'}</small>
        </article>
        <article className="glass card kpi-card with-ring">
          <div>
            <span>Tamamlanan</span>
            <b>{c ? c.TAMAMLANDI : '–'}</b>
            <small>Günün %{donePct}'i bitti</small>
          </div>
          <Ring value={donePct} size={76} label={`Tamamlanan %${donePct}`} />
        </article>
        <article className="glass card kpi-card">
          <span>Gelmeyen</span>
          <div className="kpi-line"><b>{c ? c.GELMEDI : '–'}</b>{c && c.IPTAL > 0 && <span className="badge tiny warn">{c.IPTAL} iptal</span>}</div>
          <small>Bugün haber vermeden gelmeyen</small>
        </article>
      </div>

      {can('rapor:oku') && <Reports toneOf={toneOf} />}

      <div className="dash">
        <article className="glass card units">
          <h2>Ünitler</h2>
          <div className="units-row">
          {data?.units.map((u) => (
            <div key={u.id} className={`unit ${u.busyWith ? 'busy' : ''}`}>
              <i aria-hidden="true" />
              <div>
                <strong>{u.name}</strong>
                <small>{u.busyWith ? <>{busyPatient(u) ? <PatientName id={busyPatient(u)!} name={u.busyWith} /> : u.busyWith} · {hm(u.until!)}'e kadar</> : 'Boş'}</small>
              </div>
            </div>
          ))}
          </div>
        </article>

        <article className="glass card table-card">
          <div className="card-head">
            <h2>Bugünkü randevular</h2>
            <label className="filter">
              <Filter size={14} strokeWidth={1.5} aria-hidden="true" />
              <span className="sr">Hekim</span>
              <Select value={doctor} onChange={(e) => setDoctor(e.target.value)} aria-label="Hekime göre süz">
                <option value="">Tüm hekimler</option>
                {meta?.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </label>
          </div>
          {data && !rows.length && <p className="muted">Bugün için randevu yok.</p>}
          {rows.length > 0 && (
            <div className="table-wrap">
              <table className="appt-table">
                <thead>
                  <tr><th>Saat</th><th>Hasta</th><th>İşlem</th><th>Hekim</th><th>Ünit</th><th>Durum</th><th><span className="sr">İşlemler</span></th></tr>
                </thead>
                <tbody>
                  {rows.map((a) => (
                    <tr
                      key={a.id}
                      className="clickable"
                      tabIndex={0}
                      aria-label={`${a.patient.name} hasta özetini aç`}
                      onClick={(e) => !(e.target as HTMLElement).closest('button') && openPatient(a.patient.id, null, a)}
                      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && openPatient(a.patient.id, null, a)}
                    >
                      <td className="time">{hm(a.startsAt)}</td>
                      <td>
                        <PatientName id={a.patient.id} name={a.patient.name} />{' '}
                        <AlertChip alerts={a.patient.alerts} />
                        {a.isEmergency && <span className="badge tiny warn">Acil</span>}
                        {a.patient.noShowCount >= 2 && <span className="badge tiny warn">{a.patient.noShowCount} kez gelmedi</span>}
                      </td>
                      <td className="muted">{a.procedure?.name ?? '—'}</td>
                      <td><span className="who"><Avatar name={a.doctor.name} tone={toneOf(a.doctor.id)} size="sm" />{a.doctor.name}</span></td>
                      <td className="muted">{a.unit?.name ?? '—'}</td>
                      <td><span className={`status st-${a.status}`}>{APPOINTMENT_STATUS_LABELS[a.status]}</span></td>
                      <td className="acts">
                        {write && QUICK[a.status]?.map((q) => (
                          <button key={q.to} className={`btn small ${q.danger ? 'danger' : q.to === 'ODADA' ? 'primary' : ''}`} disabled={busy === a.id} onClick={() => move(a.id, q.to)}>
                            {q.label}
                          </button>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

      </div>
      {pick && (
        <PatientPicker
          title={pick === 'odeme' ? 'Ödeme al: hasta seçin' : 'Reçete yaz: hasta seçin'}
          onClose={() => setPick(null)}
          onPick={(p) => {
            openPatient(p.id, pick);
            setPick(null);
          }}
        />
      )}
    </section>
  );
}
