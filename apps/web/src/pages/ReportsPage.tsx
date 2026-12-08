import {
  formatKurus, PATIENT_SOURCE_LABELS, REJECT_REASONS, reportRangeError,
  type ReportDetail, type ReportDoctorRow,
} from '@dentclub/shared';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { clinicDate } from '../format';
import './reports-page.css';

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const short = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}`;
const pct = (v: number | null) => (v === null ? '—' : `%${v}`);

/** Y-01…Y-06 Raporlar. Hekimler birbirinin rakamını görür; gece hekimi ayrı tabloda (kendisi yalnız kendini görür). */
export function ReportsPage() {
  const today = clinicDate();
  const [range, setRange] = useState({ from: `${today.slice(0, 8)}01`, to: today });
  const [data, setData] = useState<ReportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const presets: [string, () => { from: string; to: string }][] = [
    ['Bugün', () => ({ from: today, to: today })],
    ['Son 7 gün', () => ({ from: addDays(today, -6), to: today })],
    ['Bu ay', () => ({ from: `${today.slice(0, 8)}01`, to: today })],
    ['Son 3 ay', () => ({ from: addDays(today, -89), to: today })],
  ];

  useEffect(() => {
    const err = reportRangeError(range.from, range.to);
    if (err) { setError(err); return; }
    setError(null);
    let live = true;
    api.reportDetail(range.from, range.to).then((d) => live && setData(d)).catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [range.from, range.to]);

  const d = data;
  const sum = (k: 'appointments' | 'completed' | 'noShow' | 'newPatients' | 'collectedKurus') => d?.daily.reduce((n, x) => n + x[k], 0) ?? 0;
  const day = d?.daily.length === 1 ? d.daily[0] : null;
  const maxDay = Math.max(1, ...(d?.daily.map((x) => x.appointments) ?? [1]));
  const maxSrc = Math.max(1, ...(d?.sources.map((x) => x.count) ?? [1]));
  const dayDocs = d?.doctors.filter((x) => x.role !== 'GECE_HEKIMI') ?? [];
  const nightDocs = d?.doctors.filter((x) => x.role === 'GECE_HEKIMI') ?? [];

  return (
    <div className="page reports-page">
      <div className="page-head"><h1>Raporlar</h1></div>
      <div className="glass card rp-filter">
        <div className="seg">{presets.map(([l, f]) => { const r = f(); return <button key={l} aria-pressed={r.from === range.from && r.to === range.to} onClick={() => setRange(r)}>{l}</button>; })}</div>
        <div className="rp-dates">
          <div className="field"><label htmlFor="rp-f">Başlangıç</label><input id="rp-f" type="date" max={range.to} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></div>
          <div className="field"><label htmlFor="rp-t">Bitiş</label><input id="rp-t" type="date" max={today} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div>
        </div>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!d ? !error && <p className="muted">Yükleniyor…</p> : (
        <div className="rp-grid">
          <section className="glass card rp-wide">
            <div className="card-head"><div><h2>Günlük özet</h2><small className="muted">{day ? short(day.date) : `${short(d.from)} – ${short(d.to)}`}</small></div></div>
            <div className="rp-kpis">
              <div><span>Randevu</span><b>{sum('appointments')}</b></div>
              <div><span>Tamamlanan</span><b>{sum('completed')}</b></div>
              <div><span>Gelmeyen</span><b>{sum('noShow')}</b></div>
              <div><span>Yeni hasta</span><b>{sum('newPatients')}</b></div>
              <div><span>Tahsilat</span><b>{formatKurus(sum('collectedKurus'))}</b></div>
            </div>
            {d.daily.length > 1 && (
              <div className="rp-bars" role="img" aria-label="Günlük randevu sayısı">
                {d.daily.map((x) => (
                  <div key={x.date} title={`${short(x.date)}: ${x.appointments} randevu · ${formatKurus(x.collectedKurus)}`}>
                    <i style={{ height: `${(x.appointments / maxDay) * 100}%` }} />
                    {d.daily.length <= 31 && <small>{Number(x.date.slice(8))}</small>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="glass card rp-wide">
            <div className="card-head"><div><h2>Hekim bazında iş ve ciro</h2><small className="muted">Ciro: hekimin planlarına bağlı net tahsilat</small></div></div>
            <DoctorTable rows={dayDocs} />
            {nightDocs.length > 0 && <><h3 className="rp-sub">Gece hekimi</h3><DoctorTable rows={nightDocs} /></>}
            {d.unassignedKurus !== 0 && <small className="muted">Plana bağlanmamış tahsilat: {formatKurus(d.unassignedKurus)}</small>}
          </section>

          <section className="glass card">
            <div className="card-head"><div><h2>Hasta kaynağı</h2><small className="muted">{d.sources.reduce((n, s) => n + s.count, 0)} yeni hasta</small></div></div>
            {d.sources.length === 0 ? <p className="muted">Bu aralıkta yeni hasta yok.</p> : (
              <ul className="rp-hbars">
                {d.sources.map((s) => <li key={s.source}><span>{PATIENT_SOURCE_LABELS[s.source]}</span><i><em style={{ width: `${(s.count / maxSrc) * 100}%` }} /></i><b>{s.count}</b></li>)}
              </ul>
            )}
          </section>

          <section className="glass card">
            <div className="card-head"><div><h2>Teklif kabul / ret</h2><small className="muted">Aralıkta karara bağlananlar</small></div></div>
            <div className="rp-kpis">
              <div><span>Kabul oranı</span><b>{pct(d.offers.rate)}</b></div>
              <div><span>Kabul</span><b>{d.offers.accepted}</b><small>{formatKurus(d.offers.acceptedKurus)}</small></div>
              <div><span>Ret</span><b>{d.offers.rejected}</b><small>{formatKurus(d.offers.rejectedKurus)}</small></div>
              <div><span>Bekleyen</span><b>{d.offers.pending}</b></div>
            </div>
            {d.offers.reasons.length > 0 && <p className="muted">Ret nedenleri: {d.offers.reasons.map((r) => `${REJECT_REASONS[r.reason]} ${r.count}`).join(' · ')}</p>}
          </section>

          <section className="glass card">
            <div className="card-head"><div><h2>Gelmeme oranı</h2><small className="muted">Zamanı geçmiş randevular içinde</small></div></div>
            <div className="rp-kpis">
              <div><span>Oran</span><b>{pct(d.noShow.rate)}</b></div>
              <div><span>Gelmeyen</span><b>{d.noShow.missed}</b></div>
              <div><span>Randevu</span><b>{d.noShow.due}</b></div>
            </div>
          </section>

          <section className="glass card">
            <div className="card-head"><div><h2>Açık bakiye</h2><small className="muted">Bugün itibarıyla · {d.balance.patientCount} hasta</small></div><b className="rp-total">{formatKurus(d.balance.totalKurus)}</b></div>
            {d.balance.patients.length === 0 ? <p className="muted">Açık bakiye yok.</p> : (
              <ul className="rp-list">
                {d.balance.patients.slice(0, 15).map((p) => (
                  <li key={p.id}><a href={`#hastalar/${p.id}/odeme`}>{p.name}</a><small className="muted">{p.doctor ?? ''}</small><b>{formatKurus(p.remainingKurus)}</b></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function DoctorTable({ rows }: { rows: ReportDoctorRow[] }) {
  if (!rows.length) return <p className="muted">Kayıt yok.</p>;
  return (
    <div className="table-wrap">
      <table className="appt-table rp-table">
        <thead><tr><th>Hekim</th><th>Randevu</th><th>Tamamlanan</th><th>Gelmeyen</th><th>Kabul edilen teklif</th><th>Ciro</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td><td>{r.appointments}</td><td>{r.completed}</td>
              <td>{r.noShow} <small className="muted">{r.noShowRate === null ? '' : `%${r.noShowRate}`}</small></td>
              <td>{formatKurus(r.acceptedKurus)}</td><td><b>{formatKurus(r.collectedKurus)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
