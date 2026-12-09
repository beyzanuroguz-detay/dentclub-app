import {
  formatKurus, PATIENT_SOURCE_LABELS, REJECT_REASONS, reportRangeError,
  type ReportDetail, type ReportDoctorRow, type ReportPeriod,
} from '@dentclub/shared';
import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { PatientName } from '../components/PatientName';
import { Reports } from '../components/Reports';
import { DateInput } from '../components/ui';
import { clinicDate } from '../format';
import './reports-page.css';

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const short = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}`;
const pct = (v: number | null) => (v === null ? '—' : `%${v}`);

/** CSV (Excel, noktalı virgül) olarak indirir. */
function exportCsv(d: ReportDetail) {
  const lines: (string | number)[][] = [
    ['Rapor', `${d.from} – ${d.to}`], [],
    ['Gün', 'Randevu', 'Tamamlanan', 'Gelmeyen', 'Yeni hasta'], ...d.daily.map((x) => [x.date, x.appointments, x.completed, x.noShow, x.newPatients]), [],
    ['Hekim', 'Randevu', 'Tamamlanan', 'Gelmeyen', 'Gelmeme %', 'Kabul edilen teklif', 'Reddedilen teklif'],
    ...d.doctors.map((r) => [r.name, r.appointments, r.completed, r.noShow, r.noShowRate ?? '', r.accepted, r.rejected]), [],
    ['Hasta kaynağı', 'Yeni hasta'], ...d.sources.map((s) => [PATIENT_SOURCE_LABELS[s.source], s.count]), [],
    ['Teklif', 'Kabul', d.offers.accepted, 'Ret', d.offers.rejected, 'Bekleyen', d.offers.pending, 'Kabul %', d.offers.rate ?? ''],
    ...d.offers.reasons.map((r) => ['Ret nedeni', REJECT_REASONS[r.reason], r.count]), [],
    ['Gelmeme', 'Randevu', d.noShow.due, 'Gelmeyen', d.noShow.missed, 'Oran %', d.noShow.rate ?? ''], [],
    ['Açık bakiye (bugün)', formatKurus(d.balance.totalKurus), `${d.balance.patientCount} hasta`], ...d.balance.patients.map((p) => [p.name, p.doctor ?? '', formatKurus(p.remainingKurus)]),
  ];
  const csv = '\uFEFF' + lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `dentclub-rapor-${d.from}_${d.to}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Y-01…Y-06 Raporlar. Hekimler birbirinin rakamını görür; gece hekimi ayrı tabloda (kendisi yalnız kendini görür). Ciro/hakediş ilk sürümde yok. */
export function ReportsPage({ toneOf }: { toneOf(doctorId: string): number | null }) {
  const today = clinicDate();
  const [range, setRange] = useState({ from: `${today.slice(0, 8)}01`, to: today });
  const [data, setData] = useState<ReportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const presets: [string, () => { from: string; to: string }][] = [
    ['Bu hafta', () => ({ from: addDays(today, 1 - (((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) + 1)), to: today })],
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

  // Üstteki tek tarih seçimi özet kartlarının dönemini de belirler
  const days = (Date.parse(range.to) - Date.parse(range.from)) / 864e5 + 1;
  const period: ReportPeriod = days <= 7 ? 'week' : days <= 31 ? 'month' : 'quarter';
  const d = data;
  const sum = (k: 'appointments' | 'completed' | 'noShow' | 'newPatients') => d?.daily.reduce((n, x) => n + x[k], 0) ?? 0;
  const day = d?.daily.length === 1 ? d.daily[0] : null;
  const maxDay = Math.max(1, ...(d?.daily.map((x) => x.appointments) ?? [1]));
  const maxSrc = Math.max(1, ...(d?.sources.map((x) => x.count) ?? [1]));
  const dayDocs = d?.doctors.filter((x) => x.role !== 'GECE_HEKIMI') ?? [];
  const nightDocs = d?.doctors.filter((x) => x.role === 'GECE_HEKIMI') ?? [];

  return (
    <div className="page reports-page">
      <div className="page-head"><h1>Raporlar</h1>{d && <button className="btn" onClick={() => exportCsv(d)}><Download size={15} strokeWidth={1.5} /> Dışa aktar</button>}</div>
      <div className="glass card rp-filter">
        <div className="seg">{presets.map(([l, f]) => { const r = f(); return <button key={l} aria-pressed={r.from === range.from && r.to === range.to} onClick={() => setRange(r)}>{l}</button>; })}</div>
        <div className="rp-dates">
          <div className="field"><label htmlFor="rp-f">Başlangıç</label><DateInput id="rp-f" max={range.to} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></div>
          <div className="field"><label htmlFor="rp-t">Bitiş</label><DateInput id="rp-t" max={today} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div>
        </div>
      </div>
      <Reports toneOf={toneOf} period={period} />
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
            </div>
            {d.daily.length > 1 && (
              <div className="rp-bars" role="img" aria-label="Günlük randevu sayısı">
                {d.daily.map((x) => (
                  <div key={x.date} className={x.date === today ? 'on' : ''} title={`${short(x.date)}: ${x.appointments} randevu`}>
                    <i style={{ height: `${(x.appointments / maxDay) * 100}%` }} />
                    {d.daily.length <= 31 && <small>{Number(x.date.slice(8))}</small>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="glass card rp-wide">
            <div className="card-head"><div><h2>Hekim bazında iş</h2><small className="muted">Hekimler birbirinin rakamlarını görür</small></div></div>
            <DoctorTable rows={dayDocs} />
            {nightDocs.length > 0 && <><h3 className="rp-sub">Gece hekimi</h3><DoctorTable rows={nightDocs} /></>}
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
              <div><span>Kabul</span><b>{d.offers.accepted}</b></div>
              <div><span>Ret</span><b>{d.offers.rejected}</b></div>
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
                  <li key={p.id}><PatientName id={p.id} name={p.name} tab="odeme" /><small className="muted">{p.doctor ?? ''}</small><b>{formatKurus(p.remainingKurus)}</b></li>
                ))}
              </ul>
            )}
          </section>

          {d.ops && (
            <section className="glass card">
              <div className="card-head"><div><h2>Operasyon uyarıları</h2><small className="muted">Bugün itibarıyla</small></div></div>
              <ul className="rp-list">
                <li><a href="#hatirlatma">Yarım kalan tedavi</a><small className="muted">onaylı planda yapılmamış kalem</small><b>{d.ops.unfinished}</b></li>
                <li><a href="#lab">Teslimi geçen laboratuvar işi</a><small className="muted">labda, teslim tarihi geçti</small><b>{d.ops.lateLab}</b></li>
              </ul>
            </section>
          )}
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
        <thead><tr><th>Hekim</th><th>Randevu</th><th>Tamamlanan</th><th>Gelmeyen</th><th>Teklif kabul / ret</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td><td>{r.appointments}</td><td>{r.completed}</td>
              <td>{r.noShow} <small className="muted">{r.noShowRate === null ? '' : `%${r.noShowRate}`}</small></td>
              <td>{r.accepted} / {r.rejected}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
