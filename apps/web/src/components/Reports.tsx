import { PATIENT_SOURCE_LABELS, type ReportPeriod, type ReportSummary } from '@dentclub/shared';
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { Avatar } from './Avatar';
import { Ring } from './Ring';
import './reports.css';

const PERIODS: { key: ReportPeriod; label: string; unit: string }[] = [
  { key: 'week', label: 'Bu hafta', unit: 'geçen hafta' },
  { key: 'month', label: 'Bu ay', unit: 'geçen ay' },
  { key: 'quarter', label: 'Son 3 ay', unit: 'önceki 3 ay' },
];

/** Bugün ekranındaki rapor kartları (yalnız rapor:oku yetkisi olanlar). */
export function Reports({ toneOf }: { toneOf(doctorId: string): number | null }) {
  const [period, setPeriod] = useState<ReportPeriod>('week');
  const [data, setData] = useState<ReportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Grafikte seçili sütun; seçim yoksa içinde bulunulan gün/hafta. */
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.reports(period).then((d) => live && setData(d), (e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [period]);

  const p = PERIODS.find((x) => x.key === period)!;
  const maxBucket = Math.max(1, ...(data?.buckets.map((b) => b.count) ?? [1]));
  const maxSource = Math.max(1, ...(data?.sources.map((s) => s.count) ?? [1]));
  const rates = data?.noShow.filter((n) => n.rate !== null) as { weekStart: string; rate: number }[] | undefined;
  const last = rates?.[rates.length - 1];
  const prev = rates?.[rates.length - 2];
  const peak = data ? data.buckets.reduce((a, b) => (b.count > a.count ? b : a), data.buckets[0]) : null;

  const selected = data?.buckets.some((b) => b.start === picked) ? picked : data?.buckets.find((b) => b.isCurrent)?.start;
  const isOn = (b: ReportSummary['buckets'][number]) => b.start === selected;

  return (
    <section className="reports" aria-labelledby="rap-h">
      <div className="reports-head">
        <h2 id="rap-h">Raporlar</h2>
        <div className="seg" role="group" aria-label="Dönem">
          {PERIODS.map((x) => (
            <button key={x.key} type="button" aria-pressed={period === x.key} onClick={() => setPeriod(x.key)}>
              {x.label}
            </button>
          ))}
        </div>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}

      <div className="rcards stagger">
        <article className="glass card rcard">
          <header>
            <h3>{period === 'quarter' ? 'Haftalara göre randevu' : 'Günlere göre randevu'}</h3>
            {data && <span>{data.total} randevu · {p.unit} {data.previousTotal}</span>}
          </header>
          <div className="bars" role="group" aria-label="Sütun seç">
            {data?.buckets.map((b) => (
              <button type="button" key={b.start} className="bar-col" aria-pressed={isOn(b)} aria-label={`${b.label}: ${b.count} randevu`} title={`${b.label}: ${b.count} randevu`} onClick={() => setPicked(b.start)}>
                <i style={{ height: `${(b.count / maxBucket) * 100}%` }}>{(isOn(b) || b === peak) && b.count > 0 && <span>{b.count}</span>}</i>
              </button>
            ))}
          </div>
          <div className={`bar-labels ${data && data.buckets.length > 14 ? 'sparse' : ''}`}>
            {data?.buckets.map((b, i) => (
              <span key={b.start} className={isOn(b) ? 'cur' : ''}>
                {data.buckets.length > 14 && i % 5 !== 0 && !isOn(b) ? '' : b.isCurrent && period === 'week' ? 'Bugün' : b.label}
              </span>
            ))}
          </div>
        </article>

        <article className="glass card rcard">
          <header>
            <h3>Yeni hastalar nereden geldi?</h3>
            {data && <span>{data.newPatients} yeni hasta</span>}
          </header>
          {data && !data.sources.length && <p className="muted">Bu dönemde yeni hasta kaydı yok.</p>}
          <div className="hbars">
            {data?.sources.map((s, i) => (
              <div key={s.source} className="hbar">
                <span>{PATIENT_SOURCE_LABELS[s.source]}</span>
                <div title={`${PATIENT_SOURCE_LABELS[s.source]}: ${s.count}`}>
                  <i style={{ width: `${(s.count / maxSource) * 100}%` }} className={i === 0 ? 'top' : ''} />
                </div>
                <b>{s.count}</b>
              </div>
            ))}
          </div>
        </article>

        <article className="glass card rcard">
          <header>
            <h3>Gelmeme oranı</h3>
            <span>Son 8 hafta</span>
          </header>
          <div className="kpi">
            <b>{last ? `%${last.rate}` : '–'}</b>
            {last && prev && last.rate !== prev.rate && (
              <span className={last.rate < prev.rate ? 'good' : 'bad'}>
                {last.rate < prev.rate ? '▼' : '▲'} {Math.abs(last.rate - prev.rate)} puan
              </span>
            )}
          </div>
          <Trend points={data?.noShow.map((n) => n.rate) ?? []} />
          <div className="trend-labels"><span>8 hafta önce</span><span>Bu hafta</span></div>
        </article>

        <article className="glass card rcard">
          <header>
            <h3>Hekim doluluğu</h3>
            <span>{p.label}</span>
          </header>
          <div className="rings">
            {data?.doctors.map((d) => (
              <div key={d.id} className="ring-item">
                <Ring value={d.occupancy ?? 0} size={92} label={`${d.name} doluluk %${d.occupancy ?? 0}`} />
                <span className="who"><Avatar name={d.name} tone={toneOf(d.id)} size="sm" />{d.name.replace(/^Dt\.\s*/, '').split(' ')[0]}</span>
                <small>{d.appointments} randevu</small>
              </div>
            ))}
          </div>
          <p className="muted small">Teklif kabul oranı ve geciken taksitler, tedavi planı (DENT-9) ve ödeme takibi (DENT-16) modülleriyle eklenecek.</p>
        </article>
      </div>
    </section>
  );
}

/** Tek seri çizgi: boş haftalar atlanır, son değer etiketlenir. */
function Trend({ points }: { points: (number | null)[] }) {
  const id = useId();
  const max = 30;
  const w = 700;
  const h = 110;
  const xy = points.map((v, i) => (v === null ? null : [(i * w) / Math.max(1, points.length - 1), h - (Math.min(v, max) / max) * h] as const));
  const path = xy.filter(Boolean).map((p, i) => `${i ? 'L' : 'M'}${p![0].toFixed(0)},${p![1].toFixed(0)}`).join(' ');
  const lastPt = [...xy].reverse().find(Boolean);
  return (
    <div className="trend" role="img" aria-label={`Haftalık gelmeme oranı: ${points.map((p) => (p === null ? 'veri yok' : `%${p}`)).join(', ')}`}>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.24" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {lastPt && <path d={`${path} L${lastPt[0].toFixed(0)},${h} L${xy.find(Boolean)![0].toFixed(0)},${h} Z`} fill={`url(#${id})`} />}
        <path d={path} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {lastPt && <span className="trend-end" style={{ top: `${(lastPt[1] / h) * 100}%` }}>%{points.filter((p) => p !== null).slice(-1)[0]}</span>}
    </div>
  );
}
