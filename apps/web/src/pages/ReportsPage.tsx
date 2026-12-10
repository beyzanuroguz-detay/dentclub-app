import {
  formatKurus, PATIENT_SOURCE_LABELS, REJECT_REASONS, reportRangeError,
  type ReportDetail, type ReportDoctorRow, type ReportPeriod,
} from '@dentclub/shared';
import { Download } from 'lucide-react';
import { type CSSProperties, useEffect, useState } from 'react';
import { api } from '../api';
import { Avatar } from '../components/Avatar';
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
  const appts = sum('appointments');
  const done = sum('completed');
  const srcTotal = d?.sources.reduce((n, s) => n + s.count, 0) ?? 0;
  const dayDocs = d?.doctors.filter((x) => x.role !== 'GECE_HEKIMI') ?? [];
  const nightDocs = d?.doctors.filter((x) => x.role === 'GECE_HEKIMI') ?? [];
  const decided = d ? d.offers.accepted + d.offers.rejected + d.offers.pending : 0;
  const share = (n: number) => (decided ? `${(n / decided) * 100}%` : '0');

  return (
    <div className="page reports-page">
      <div className="rp-head">
        <div><h1>Raporlar</h1><small className="muted">{short(range.from)} – {short(range.to)} dönemi</small></div>
        <div className="rp-tools">
          <div className="seg">{presets.map(([l, f]) => { const r = f(); return <button key={l} aria-pressed={r.from === range.from && r.to === range.to} onClick={() => setRange(r)}>{l}</button>; })}</div>
          <DateInput aria-label="Başlangıç" max={range.to} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          <DateInput aria-label="Bitiş" max={today} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          {d && <button className="btn" onClick={() => exportCsv(d)}><Download size={15} strokeWidth={1.5} /> Dışa aktar</button>}
        </div>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!d ? !error && <p className="muted">Yükleniyor…</p> : (
        <>
          <div className="rp-stats">
            <Stat label="Randevu" value={appts} note={`${d.daily.length} gün`} />
            <Stat label="Tamamlanan" value={done} note={appts ? `%${Math.round((done / appts) * 100)} tamamlandı` : undefined} tone="ok" />
            <Stat label="Gelmeme oranı" value={pct(d.noShow.rate)} note={`${d.noShow.missed} / ${d.noShow.due} randevu`} tone={d.noShow.rate !== null && d.noShow.rate > 10 ? 'bad' : undefined} />
            <Stat label="Yeni hasta" value={sum('newPatients')} />
            <Stat label="Teklif kabul" value={pct(d.offers.rate)} note={`${d.offers.accepted} kabul · ${d.offers.rejected} ret`} />
          </div>

          <div className="rp-grid">
            <section className="glass card rp-span2">
              <div className="card-head">
                <div><h2>Randevu genel bakış</h2><small className="muted">Günlük randevu ve tamamlanan</small></div>
                <div className="rp-legend"><span><i className="all" />Randevu</span><span><i className="done" />Tamamlanan</span></div>
              </div>
              <DailyChart rows={d.daily} today={today} />
            </section>

            <section className="glass card">
              <div className="card-head"><div><h2>Hasta kaynağı</h2><small className="muted">{srcTotal} yeni hasta</small></div></div>
              {d.sources.length === 0 ? <p className="muted">Bu aralıkta yeni hasta yok.</p> : (
                <ul className="rp-src">
                  {d.sources.map((s, i) => (
                    <li key={s.source} style={{ '--c': `var(--ch-${(i % 5) + 1})` } as CSSProperties}>
                      <span><i className="dot" />{PATIENT_SOURCE_LABELS[s.source]}</span>
                      <b>{s.count}</b><small>%{Math.round((s.count / srcTotal) * 100)}</small>
                      <em><u style={{ width: `${(s.count / srcTotal) * 100}%` }} /></em>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="glass card rp-span3">
              <div className="card-head"><div><h2>Hekim performansı</h2><small className="muted">Hekimler birbirinin rakamlarını görür</small></div></div>
              <DoctorTable rows={dayDocs} toneOf={toneOf} />
              {nightDocs.length > 0 && <><h3 className="rp-sub">Gece hekimi</h3><DoctorTable rows={nightDocs} toneOf={toneOf} /></>}
            </section>

            <section className="glass card">
              <div className="card-head"><div><h2>Teklif kabul / ret</h2><small className="muted">{decided} teklif</small></div><b className="rp-total">{pct(d.offers.rate)}</b></div>
              <div className="rp-stack" role="img" aria-label={`Kabul ${d.offers.accepted}, ret ${d.offers.rejected}, bekleyen ${d.offers.pending}`}>
                <i className="ok" style={{ width: share(d.offers.accepted) }} /><i className="bad" style={{ width: share(d.offers.rejected) }} /><i className="wait" style={{ width: share(d.offers.pending) }} />
              </div>
              <ul className="rp-keys">
                <li><i className="dot ok" />Kabul<b>{d.offers.accepted}</b></li>
                <li><i className="dot bad" />Ret<b>{d.offers.rejected}</b></li>
                <li><i className="dot wait" />Bekleyen<b>{d.offers.pending}</b></li>
              </ul>
              {d.offers.reasons.length > 0 && <div className="rp-chips">{d.offers.reasons.map((r) => <span key={r.reason} className="badge muted">{REJECT_REASONS[r.reason]} · {r.count}</span>)}</div>}
            </section>

            <section className="glass card">
              <div className="card-head"><div><h2>Açık bakiye</h2><small className="muted">Bugün itibarıyla · {d.balance.patientCount} hasta</small></div><b className="rp-total">{formatKurus(d.balance.totalKurus)}</b></div>
              {d.balance.patients.length === 0 ? <p className="muted">Açık bakiye yok.</p> : (
                <ul className="rp-list">
                  {d.balance.patients.slice(0, 8).map((p) => (
                    <li key={p.id}><PatientName id={p.id} name={p.name} tab="odeme" /><small className="muted">{p.doctor ?? ''}</small><b>{formatKurus(p.remainingKurus)}</b></li>
                  ))}
                </ul>
              )}
            </section>

            {d.ops && (
              <section className="glass card">
                <div className="card-head"><div><h2>Operasyon uyarıları</h2><small className="muted">Bugün itibarıyla</small></div></div>
                <div className="rp-ops">
                  <a href="#hatirlatma" className={d.ops.unfinished ? 'warn' : ''}><b>{d.ops.unfinished}</b><span>Yarım kalan tedavi</span></a>
                  <a href="#lab" className={d.ops.lateLab ? 'warn' : ''}><b>{d.ops.lateLab}</b><span>Teslimi geçen lab işi</span></a>
                </div>
              </section>
            )}
          </div>
          <Reports toneOf={toneOf} period={period} />
        </>
      )}
    </div>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: number | string; note?: string; tone?: 'ok' | 'bad' }) {
  return (
    <div className="glass rp-stat">
      <span>{label}</span>
      <b>{value}</b>
      {note && <small className={tone ? `badge ${tone === 'ok' ? 'ok' : 'danger'}` : 'muted'}>{note}</small>}
    </div>
  );
}

/** Izgaralı sütun grafik: sütun = randevu, içindeki koyu kısım = tamamlanan. */
function DailyChart({ rows, today }: { rows: ReportDetail['daily']; today: string }) {
  const step = Math.max(1, Math.ceil(Math.max(1, ...rows.map((x) => x.appointments)) / 4));
  const top = step * 4;
  const every = Math.ceil(rows.length / 12);
  return (
    <div className="rp-chart">
      <div className="rp-y" aria-hidden>{[4, 3, 2, 1, 0].map((i) => <span key={i}>{step * i}</span>)}</div>
      <div className="rp-plot" role="img" aria-label="Günlük randevu ve tamamlanan sayısı">
        {rows.map((x) => (
          <div key={x.date} className={`rp-col${x.date === today ? ' on' : ''}`} title={`${short(x.date)}: ${x.appointments} randevu, ${x.completed} tamamlanan`}>
            <i style={{ height: `${(x.appointments / top) * 100}%` }}>
              {x.date === today && x.appointments > 0 && <span>{x.appointments}</span>}
              <em style={{ height: x.appointments ? `${(x.completed / x.appointments) * 100}%` : 0 }} />
            </i>
          </div>
        ))}
      </div>
      <div />
      <div className="rp-x" aria-hidden>{rows.map((x, i) => <span key={x.date}>{i % every === 0 || x.date === today ? short(x.date) : ''}</span>)}</div>
    </div>
  );
}

function DoctorTable({ rows, toneOf }: { rows: ReportDoctorRow[]; toneOf(doctorId: string): number | null }) {
  if (!rows.length) return <p className="muted">Kayıt yok.</p>;
  return (
    <div className="table-wrap">
      <table className="appt-table rp-table">
        <thead><tr><th>Hekim</th><th>Randevu</th><th>Tamamlanma</th><th>Gelmeyen</th><th>Teklif kabul / ret</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const rate = r.appointments ? Math.round((r.completed / r.appointments) * 100) : 0;
            return (
              <tr key={r.id}>
                <td><span className="rp-doc"><Avatar name={r.name} tone={toneOf(r.id)} size="sm" />{r.name}</span></td>
                <td>{r.appointments}</td>
                <td><span className="rp-prog"><em><u style={{ width: `${rate}%` }} /></em>{r.completed} <small className="muted">%{rate}</small></span></td>
                <td>{r.noShow ? <span className={`badge ${r.noShowRate !== null && r.noShowRate > 10 ? 'danger' : 'muted'}`}>{r.noShow} · %{r.noShowRate ?? 0}</span> : <span className="muted">0</span>}</td>
                <td><span className="badge ok">{r.accepted}</span> <span className="badge danger">{r.rejected}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
