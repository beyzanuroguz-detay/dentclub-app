import {
  FDI_PERMANENT,
  FDI_PRIMARY,
  MATERIAL_STATUSES,
  SURFACE_STATUSES,
  TOOTH_STATUSES,
  TOOTH_SURFACES,
  type DentalChartView,
  type ExaminationView,
  type PatientImageView,
  type ToothRecordInput,
  type ToothRecordKind,
  type ToothRecordView,
  type ToothStatus,
  type ToothSurface,
} from '@dentclub/shared';
import { Plus, Stethoscope, Trash2, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { hm, shortDay } from '../format';
import { useSession } from '../session';
import { ImageThumb, ImageViewer } from './Images';
import './dental.css';

/** Şemada dişin altında yazan kısa kodlar. */
const CODE: Record<ToothStatus, string> = {
  CURUK: 'Ç', DOLGU: 'D', KANAL: 'K', KRON: 'Kr', KOPRU: 'Kp', IMPLANT: 'İm', EKSIK: '×', CEKIM: 'Çk', KIRIK: 'Kı', APSE: 'A', TASI: 'T', DIGER: '•',
};
/** Sorun bildiren mevcut durumlar kırmızı gösterilir. */
const PROBLEM: ToothStatus[] = ['CURUK', 'KIRIK', 'APSE', 'TASI'];

const recLabel = (r: Pick<ToothRecordView, 'status' | 'surfaces'>) =>
  `${TOOTH_STATUSES[r.status]}${r.surfaces.length ? ` (${r.surfaces.join('')})` : ''}`;

type Dentition = 'KALICI' | 'SUT';

/** M-02 · FDI diş şeması. Mevcut durum dolu, plan kesik çizgili ve farklı renkte gösterilir. */
export function ToothChart({
  records,
  selected,
  onSelect,
  dentition,
  compact,
}: {
  records: Pick<ToothRecordView, 'tooth' | 'kind' | 'status' | 'surfaces'>[];
  selected?: number | null;
  onSelect(t: number): void;
  dentition: Dentition;
  compact?: boolean;
}) {
  const set = dentition === 'KALICI' ? FDI_PERMANENT : FDI_PRIMARY;
  const by = (t: number) => records.filter((r) => r.tooth === t);
  const row = (teeth: readonly number[], upper: boolean) => (
    <div className={`arch ${upper ? 'upper' : 'lower'}`}>
      {teeth.map((t, i) => {
        const rs = by(t);
        const now = rs.filter((r) => r.kind === 'MEVCUT');
        const plan = rs.filter((r) => r.kind === 'PLAN');
        const missing = now.some((r) => r.status === 'EKSIK' || r.status === 'CEKIM');
        const problem = now.some((r) => PROBLEM.includes(r.status));
        const title = [`Diş ${t}`, ...now.map((r) => `Mevcut: ${recLabel(r)}`), ...plan.map((r) => `Plan: ${recLabel(r)}`)].join('\n');
        return (
          <button
            type="button"
            key={t}
            className={`tooth ${selected === t ? 'sel' : ''} ${missing ? 'missing' : ''} ${now.length ? 'has-now' : ''} ${problem ? 'problem' : ''} ${plan.length ? 'has-plan' : ''} ${i === teeth.length / 2 ? 'mid' : ''}`}
            onClick={() => onSelect(t)}
            title={title}
            aria-label={title.replace(/\n/g, ', ')}
            aria-pressed={selected === t}
          >
            <span className="t-num">{t}</span>
            <span className="t-glyph" aria-hidden="true">
              <span className="t-codes">
                {now.slice(0, 2).map((r, j) => <i key={`n${j}`} className="c-now">{CODE[r.status]}</i>)}
                {plan.slice(0, 2).map((r, j) => <i key={`p${j}`} className="c-plan">{CODE[r.status]}</i>)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className={`chart ${compact ? 'compact' : ''}`} role="group" aria-label="FDI diş şeması">
      <span className="jaw-label">Üst çene</span>
      {row(set.upper, true)}
      <div className="occlusal" aria-hidden="true"><span>Sağ</span><span>Sol</span></div>
      {row(set.lower, false)}
      <span className="jaw-label">Alt çene</span>
    </div>
  );
}

export function ChartLegend() {
  return (
    <ul className="legend chart-legend">
      <li><i className="lg now" />Mevcut durum</li>
      <li><i className="lg problem" />Sorun (çürük, kırık, apse, taş)</li>
      <li><i className="lg plan" />Plan (yapılacak)</li>
      <li><i className="lg missing" />Eksik / çekilmiş</li>
      <li className="muted">Kodlar: Ç çürük · D dolgu · K kanal · Kr kron · Kp köprü · İm implant · T taş</li>
    </ul>
  );
}

/** Hasta kartındaki "Muayene ve şema" sekmesi. */
export function DentalTab({ patientId, minor }: { patientId: string; minor: boolean }) {
  const { can } = useSession();
  const [chart, setChart] = useState<DentalChartView | null>(null);
  const [dentition, setDentition] = useState<Dentition>(minor ? 'SUT' : 'KALICI');
  const [tooth, setTooth] = useState<number | null>(null);
  const [examining, setExamining] = useState(false);
  const [openExam, setOpenExam] = useState<ExaminationView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.chart(patientId).then(setChart, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, [patientId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="glass card chart-card">
        <div className="card-head">
          <div>
            <h2>Diş şeması</h2>
            <span className="muted">FDI numaralama · dişe tıklayın: geçmiş, kayıt ve görüntüler</span>
          </div>
          <div className="row">
            <div className="seg" role="group" aria-label="Dişler">
              <button aria-pressed={dentition === 'KALICI'} onClick={() => setDentition('KALICI')}>Kalıcı</button>
              <button aria-pressed={dentition === 'SUT'} onClick={() => setDentition('SUT')}>Süt</button>
            </div>
            {can('seans:onayla') && <button className="btn primary small" onClick={() => setExamining(true)}><Stethoscope size={14} strokeWidth={1.5} />Muayene ekle</button>}
          </div>
        </div>
        {error && <div className="alert" role="alert">{error}</div>}
        <div className="chart-scroll">
          {chart ? <ToothChart records={chart.records} selected={tooth} onSelect={setTooth} dentition={dentition} /> : <p className="muted">Şema yükleniyor…</p>}
        </div>
        <ChartLegend />
      </div>

      <div className="glass card">
        <div className="card-head"><div><h2>Muayeneler</h2><span className="muted">{chart?.examinations.length ?? 0} kayıt</span></div></div>
        {chart && !chart.examinations.length && <p className="muted">Henüz muayene kaydı yok.</p>}
        <ul className="exam-list">
          {chart?.examinations.map((e) => (
            <li key={e.id}>
              <button className="exam-row" onClick={() => api.examination(e.id).then(setOpenExam)}>
                <span className="num"><strong>{shortDay(e.at)}</strong><small className="muted block">{hm(e.at)} · {e.doctor.name}</small></span>
                <span><strong>{e.complaint}</strong><small className="muted block">{e.findings}</small></span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {tooth !== null && <ToothDrawer patientId={patientId} tooth={tooth} onClose={() => setTooth(null)} onChanged={load} />}
      {examining && (
        <ExamDialog
          patientId={patientId}
          dentition={dentition}
          base={chart?.records ?? []}
          onClose={() => setExamining(false)}
          onSaved={(e) => {
            setExamining(false);
            setOpenExam(e);
            load();
          }}
        />
      )}
      {openExam && <ExamView exam={openExam} onClose={() => setOpenExam(null)} />}
    </>
  );
}

function ExamView({ exam, onClose }: { exam: ExaminationView; onClose(): void }) {
  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="ev-title">
        <header>
          <h2 id="ev-title">Muayene · {shortDay(exam.at)}</h2>
          <button className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
        </header>
        <p className="muted" style={{ margin: 0 }}>{hm(exam.at)} · {exam.doctor.name}</p>
        <dl className="an-grid">
          <div className="kv"><dt>Şikayet</dt><dd>{exam.complaint}</dd></div>
          <div className="kv"><dt>Bulgular</dt><dd>{exam.findings}</dd></div>
          {exam.note && <div className="kv"><dt>Not</dt><dd>{exam.note}</dd></div>}
        </dl>
        {exam.records.length > 0 && (
          <ul className="rec-list">
            {exam.records.map((r) => <RecordRow key={r.id} r={r} />)}
          </ul>
        )}
      </div>
    </div>
  );
}

function RecordRow({ r, onClose }: { r: ToothRecordView; onClose?(): void }) {
  return (
    <li className={`rec ${r.kind === 'PLAN' ? 'plan' : PROBLEM.includes(r.status) ? 'problem' : 'now'} ${r.closedAt ? 'closed' : ''}`}>
      <span className="rec-tooth">{r.tooth}</span>
      <span>
        <strong>{r.kind === 'PLAN' ? 'Plan: ' : ''}{recLabel(r)}</strong>
        {r.material && <small className="block">Malzeme: {r.material}</small>}
        {r.note && <small className="block muted">{r.note}</small>}
        <small className="block muted">{shortDay(r.at)} · {r.by}{r.closedAt ? ` · kapatıldı ${shortDay(r.closedAt)}` : ''}</small>
      </span>
      {onClose && !r.closedAt && <button className="btn small" onClick={onClose}>{r.kind === 'PLAN' ? 'Yapıldı / kapat' : 'Kapat'}</button>}
    </li>
  );
}

/** M-03 · Diş detayı: açık kayıtlar, yeni kayıt, geçmiş ve bu dişin görüntüleri. */
function ToothDrawer({ patientId, tooth, onClose, onChanged }: { patientId: string; tooth: number; onClose(): void; onChanged(): void }) {
  const { can } = useSession();
  const [history, setHistory] = useState<ToothRecordView[] | null>(null);
  const [images, setImages] = useState<PatientImageView[]>([]);
  const [viewing, setViewing] = useState<PatientImageView[] | null>(null);
  const [adding, setAdding] = useState(false);
  const load = () => {
    api.toothHistory(patientId, tooth).then(setHistory);
    api.images(patientId, tooth).then(setImages);
  };
  useEffect(load, [patientId, tooth]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = history?.filter((r) => !r.closedAt) ?? [];
  const closed = history?.filter((r) => r.closedAt) ?? [];
  const close = async (id: string) => {
    await api.closeToothRecord(id);
    load();
    onChanged();
  };

  return (
    <aside className="drawer glass tooth-drawer" aria-label={`Diş ${tooth}`}>
      <header className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <span className="muted">FDI</span>
          <h2>Diş {tooth}</h2>
        </div>
        <button className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
      </header>

      <section>
        <h3 className="pc-label">Şu an</h3>
        {history && !open.length && <p className="muted">Kayıt yok: sağlam kabul edilir.</p>}
        <ul className="rec-list">{open.map((r) => <RecordRow key={r.id} r={r} onClose={can('seans:onayla') ? () => close(r.id) : undefined} />)}</ul>
        {can('seans:onayla') && !adding && <button className="btn small" onClick={() => setAdding(true)}><Plus size={14} strokeWidth={1.5} />Kayıt ekle</button>}
        {adding && (
          <RecordEditor
            tooth={tooth}
            onCancel={() => setAdding(false)}
            onSubmit={async (r) => {
              await api.addToothRecord(patientId, r);
              setAdding(false);
              load();
              onChanged();
            }}
          />
        )}
      </section>

      <section>
        <h3 className="pc-label">Görüntüler</h3>
        {!images.length && <p className="muted">Bu dişe bağlı röntgen ya da fotoğraf yok.</p>}
        <div className="thumbs">
          {images.map((i) => <ImageThumb key={i.id} image={i} onOpen={() => setViewing([i])} />)}
        </div>
        {images.length > 1 && <button className="btn small" onClick={() => setViewing(images.slice(0, 2).reverse())}>Son iki tarihi karşılaştır</button>}
      </section>

      {closed.length > 0 && (
        <section>
          <h3 className="pc-label">Geçmiş</h3>
          <ul className="rec-list">{closed.map((r) => <RecordRow key={r.id} r={r} />)}</ul>
        </section>
      )}
      {viewing && <ImageViewer images={viewing} onClose={() => setViewing(null)} />}
    </aside>
  );
}

/** Tek diş kaydı düzenleyici: tür, durum, yüzey, malzeme, not. */
function RecordEditor({ tooth, onSubmit, onCancel, submitLabel = 'Ekle' }: { tooth: number; onSubmit(r: ToothRecordInput): Promise<void> | void; onCancel(): void; submitLabel?: string }) {
  const [kind, setKind] = useState<ToothRecordKind>('MEVCUT');
  const [status, setStatus] = useState<ToothStatus | ''>('');
  const [surfaces, setSurfaces] = useState<ToothSurface[]>([]);
  const [material, setMaterial] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    if (!status) return setErr('Durum seçin.');
    try {
      await onSubmit({ tooth, kind, status, surfaces, material: material || null, note: note || null });
    } catch (x) {
      setErr(x instanceof ApiError ? x.fields[0]?.message ?? x.message : 'Kaydedilemedi.');
    }
  };
  return (
    <div className="rec-editor">
      <div className="seg" role="group" aria-label="Kayıt türü">
        <button type="button" aria-pressed={kind === 'MEVCUT'} onClick={() => setKind('MEVCUT')}>Mevcut durum</button>
        <button type="button" aria-pressed={kind === 'PLAN'} onClick={() => setKind('PLAN')}>Plan</button>
      </div>
      <div className="chips">
        {(Object.keys(TOOTH_STATUSES) as ToothStatus[]).map((s) => (
          <button type="button" key={s} className={`chip ${status === s ? 'on' : ''} ${kind === 'PLAN' ? 'plan' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>{TOOTH_STATUSES[s]}</button>
        ))}
      </div>
      {status && SURFACE_STATUSES.includes(status) && (
        <div className="row">
          <span className="muted">Yüzey</span>
          {(Object.keys(TOOTH_SURFACES) as ToothSurface[]).map((s) => (
            <button type="button" key={s} className={`chip small ${surfaces.includes(s) ? 'on' : ''}`} title={TOOTH_SURFACES[s]} aria-pressed={surfaces.includes(s)} onClick={() => setSurfaces((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]))}>{s}</button>
          ))}
        </div>
      )}
      {status && MATERIAL_STATUSES.includes(status) && (
        <div className="field">
          <label htmlFor={`mat-${tooth}`}>Malzeme / marka</label>
          <input id={`mat-${tooth}`} value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="Ör. 3M Filtek Z550, zirkonyum" />
        </div>
      )}
      <div className="field">
        <label htmlFor={`note-${tooth}`}>Not (isteğe bağlı)</label>
        <input id={`note-${tooth}`} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {err && <span className="err">{err}</span>}
      <div className="row">
        <button type="button" className="btn small" onClick={onCancel}>Vazgeç</button>
        <button type="button" className="btn small primary" onClick={submit}>{submitLabel}</button>
      </div>
    </div>
  );
}

/** M-01 · Muayene: şikayet, bulgular ve şemada işaretlenen dişler tek kayıtta. */
function ExamDialog({ patientId, dentition: initialDentition, base, onClose, onSaved }: { patientId: string; dentition: Dentition; base: ToothRecordView[]; onClose(): void; onSaved(e: ExaminationView): void }) {
  const [complaint, setComplaint] = useState('');
  const [findings, setFindings] = useState('');
  const [note, setNote] = useState('');
  const [records, setRecords] = useState<ToothRecordInput[]>([]);
  const [tooth, setTooth] = useState<number | null>(null);
  const [dentition, setDentition] = useState<Dentition>(initialDentition);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      onSaved(await api.createExamination(patientId, { complaint, findings, note: note || null, records }));
    } catch (x) {
      if (x instanceof ApiError) setErrors({ _: x.message, ...Object.fromEntries(x.fields.map((f) => [f.field, f.message])) });
      setBusy(false);
    }
  }

  const preview = [...base.map((r) => ({ ...r })), ...records.map((r) => ({ ...r, surfaces: r.surfaces ?? [] }))];

  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog wide exam-dialog" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="ex-title">
        <header>
          <h2 id="ex-title">Muayene</h2>
          <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
        </header>
        {errors._ && <div className="alert" role="alert">{errors._}</div>}
        <div className="grid2">
          <div className="field">
            <label htmlFor="ex-c">Şikayet (hastanın ifadesiyle)</label>
            <textarea id="ex-c" rows={2} value={complaint} onChange={(e) => setComplaint(e.target.value)} />
            {errors.complaint && <span className="err">{errors.complaint}</span>}
          </div>
          <div className="field">
            <label htmlFor="ex-f">Bulgular</label>
            <textarea id="ex-f" rows={2} value={findings} onChange={(e) => setFindings(e.target.value)} />
            {errors.findings && <span className="err">{errors.findings}</span>}
          </div>
        </div>

        <fieldset className="na-section">
          <legend>Şemada işaretle</legend>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="muted">Dişe tıklayın, mevcut durumu ya da planı ekleyin.</span>
            <div className="seg" role="group" aria-label="Dişler">
              <button type="button" aria-pressed={dentition === 'KALICI'} onClick={() => setDentition('KALICI')}>Kalıcı</button>
              <button type="button" aria-pressed={dentition === 'SUT'} onClick={() => setDentition('SUT')}>Süt</button>
            </div>
          </div>
          <div className="chart-scroll"><ToothChart records={preview} selected={tooth} onSelect={setTooth} dentition={dentition} compact /></div>
          {tooth !== null && (
            <div className="glass inset">
              <strong>Diş {tooth}</strong>
              <RecordEditor
                key={tooth}
                tooth={tooth}
                submitLabel="Muayeneye ekle"
                onCancel={() => setTooth(null)}
                onSubmit={(r) => {
                  setRecords((x) => [...x, r]);
                  setTooth(null);
                }}
              />
            </div>
          )}
          {records.length > 0 && (
            <ul className="rec-list">
              {records.map((r, i) => (
                <li key={i} className={`rec ${r.kind === 'PLAN' ? 'plan' : PROBLEM.includes(r.status) ? 'problem' : 'now'}`}>
                  <span className="rec-tooth">{r.tooth}</span>
                  <span>
                    <strong>{r.kind === 'PLAN' ? 'Plan: ' : ''}{recLabel({ status: r.status, surfaces: r.surfaces ?? [] })}</strong>
                    {r.material && <small className="block">Malzeme: {r.material}</small>}
                    {errors[`records.${i}.tooth`] && <span className="err block">{errors[`records.${i}.tooth`]}</span>}
                  </span>
                  <button type="button" className="icon-btn small plain" aria-label="Kaldır" onClick={() => setRecords((x) => x.filter((_, j) => j !== i))}><Trash2 size={14} strokeWidth={1.5} /></button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <div className="field">
          <label htmlFor="ex-n">Not (isteğe bağlı)</label>
          <input id="ex-n" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <footer className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
          <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : `Muayeneyi kaydet${records.length ? ` (${records.length} diş kaydı)` : ''}`}</button>
        </footer>
      </form>
    </div>
  );
}

