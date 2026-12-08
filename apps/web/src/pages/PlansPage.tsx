import { formatTRY, PLAN_STATUS_LABELS, REJECT_REASONS, STAGE_DELAY_DAYS, type DelayedTreatment, type PlanStatus, type PlanSummary } from '@dentclub/shared';
import { Hourglass, Megaphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { PatientName } from '../components/PatientName';
import { PlanBadge } from '../components/Plans';
import { useDataVersion } from '../patientRoute';
import { shortDay } from '../format';
import { useSession } from '../session';
import '../components/plans.css';

const FILTERS: (PlanStatus | 'HEPSI' | 'KAMPANYA' | 'GECIKEN')[] = ['HEPSI', 'TASLAK', 'TEKLIF', 'ONAYLANDI', 'REDDEDILDI', 'GECIKEN', 'KAMPANYA'];
const label = (f: (typeof FILTERS)[number]) => (f === 'HEPSI' ? 'Tümü' : f === 'KAMPANYA' ? 'Kampanya listesi' : f === 'GECIKEN' ? 'Geciken aşamalar' : PLAN_STATUS_LABELS[f]);

/** Tüm planlar; kampanya listesi = fiyat nedeniyle reddedenler. */
export function PlansPage() {
  const { can } = useSession();
  const [f, setF] = useState<(typeof FILTERS)[number]>('TEKLIF');
  const [list, setList] = useState<PlanSummary[] | null>(null);
  const [delayed, setDelayed] = useState<DelayedTreatment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const price = can('fiyat:oku');
  const changed = useDataVersion();

  useEffect(() => {
    if (f === 'GECIKEN') {
      api.delayedTreatments().then(setDelayed, (e) => setError(e.message));
      return;
    }
    (f === 'KAMPANYA' ? api.campaignPlans() : api.plans(f === 'HEPSI' ? undefined : f)).then(setList, (e) => setError(e.message));
  }, [f, changed]);

  return (
    <section className="page plans-page">
      <header className="page-head">
        <div>
          <h1>Tedavi Planları</h1>
          <p>Bekleyen teklifler, onaylananlar ve kampanyada aranacak hastalar.</p>
        </div>
        <div className="seg wrap" role="group" aria-label="Plan durumu">
          {FILTERS.filter((x) => x !== 'KAMPANYA' || price).map((x) => (
            <button key={x} aria-pressed={f === x} onClick={() => setF(x)}>{x === 'KAMPANYA' && <Megaphone size={14} strokeWidth={1.5} />}{x === 'GECIKEN' && <Hourglass size={14} strokeWidth={1.5} />}{label(x)}</button>
          ))}
        </div>
      </header>
      {error && <div className="alert" role="alert">{error}</div>}
      {f === 'GECIKEN' ? (
        <div className="glass card">
          <p className="muted">Aşamalı tedavide sıradaki adımı {STAGE_DELAY_DAYS} günden uzun süredir bekleyen ve ileri randevusu olmayan hastalar. Arayıp randevu verin.</p>
          <div className="table-wrap">
            <table className="appt-table">
              <thead><tr><th>Hasta</th><th>Plan</th><th>Sıradaki adım</th><th>Son işlem</th><th>Bekleme</th></tr></thead>
              <tbody>
                {delayed?.map((d) => (
                  <tr key={d.planId}>
                    <td><PatientName id={d.patient.id} name={d.patient.name} tab="seans" /><small className="muted block">{d.patient.phone}</small></td>
                    <td>{d.planTitle}</td>
                    <td>{d.stage}. aşama: {d.nextItems.join(', ')}</td>
                    <td className="num">{d.lastAt ? shortDay(d.lastAt) : 'Henüz yok'}</td>
                    <td><span className="badge tiny warn">{d.days} gün</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {delayed && !delayed.length && <p className="muted">Geciken aşama yok.</p>}
        </div>
      ) : (
      <div className="glass card">
        {f === 'KAMPANYA' && <p className="muted">Fiyat nedeniyle teklifi reddeden hastalar. Kampanya döneminde aranmak üzere listelenir; mesaj gönderimi pazarlama izni olanlara yapılır.</p>}
        <div className="table-wrap">
          <table className="appt-table">
            <thead>
              <tr><th>Hasta</th><th>Plan</th><th>Hekim</th><th>Durum</th>{price && <th>Tutar</th>}<th>Güncelleme</th></tr>
            </thead>
            <tbody>
              {list?.map((p) => (
                <tr key={p.id}>
                  <td><PatientName id={p.patient.id} name={p.patient.name} tab="plan" /></td>
                  <td>{p.title}{p.version > 1 && <span className="muted"> · v{p.version}</span>}{p.optionCount > 1 && <span className="muted"> · {p.optionCount} seçenek</span>}</td>
                  <td>{p.doctor.name}</td>
                  <td><PlanBadge s={p.status} />{p.rejectReason && <small className="muted block">{REJECT_REASONS[p.rejectReason]}</small>}</td>
                  {price && <td className="num">{p.optionCount > 1 && p.status !== 'ONAYLANDI' && <span className="muted">en az </span>}{formatTRY(p.totalKurus)}</td>}
                  <td className="num">{shortDay(p.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list && !list.length && <p className="muted">Bu listede plan yok.</p>}
        {!list && !error && <p className="muted">Yükleniyor…</p>}
      </div>
      )}
    </section>
  );
}
