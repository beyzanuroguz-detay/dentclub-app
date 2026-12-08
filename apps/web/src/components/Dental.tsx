import { Portal } from './Portal';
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

/** Durumların yumuşak renk noktası (CSS değişkeni). */
const DOT: Record<ToothStatus, string> = {
  CURUK: 'var(--dot-curuk)', KIRIK: 'var(--dot-curuk)', APSE: 'var(--dot-curuk)',
  DOLGU: 'var(--dot-dolgu)', KANAL: 'var(--dot-kanal)',
  KRON: 'var(--dot-kron)', KOPRU: 'var(--dot-kron)', IMPLANT: 'var(--dot-kron)',
  TASI: 'var(--dot-diger)', DIGER: 'var(--dot-diger)', EKSIK: 'transparent', CEKIM: 'transparent',
};

const recLabel = (r: Pick<ToothRecordView, 'status' | 'surfaces'>) =>
  `${TOOTH_STATUSES[r.status]}${r.surfaces.length ? ` (${r.surfaces.join('')})` : ''}`;

/** Diş şekilleri (üst çene; alt çenede dikey çevrilir). 60 birim yükseklik, kök yukarıda. */
const SHAPES = {
  kesici: { w: 32, d: 'M12 3C10 14 9 24 8 32C6 40 7 52 10 56C13 58 19 58 22 56C25 52 26 40 24 32C23 24 22 14 20 3C18 1 14 1 12 3Z' },
  kopek: { w: 32, d: 'M13 2C10 14 9 26 8 34C6 42 9 52 16 58C23 52 26 42 24 34C23 26 22 14 19 2C17 0 15 0 13 2Z' },
  kucukazi: { w: 32, d: 'M9 4C8 14 8 24 7 32C4 38 4 50 8 55C12 58 20 58 24 55C28 50 28 38 25 32C24 24 24 14 23 4C21 2 19 6 16 14C13 6 11 2 9 4Z' },
  azi: { w: 40, d: 'M7 4C6 14 7 24 6 32C2 38 2 50 6 55C11 59 29 59 34 55C38 50 38 38 34 32C33 24 34 14 33 4C31 2 28 8 26 16C24 10 22 8 20 8C18 8 16 10 14 16C12 8 9 2 7 4Z' },
} as const;
/** Süt dişlerinde: 1–2 kesici, 3 köpek, 4–5 süt azı. */
function shapeOf(n: number) {
  const u = n % 10;
  if (u <= 2) return SHAPES.kesici;
  if (u === 3) return SHAPES.kopek;
  if (n >= 51) return SHAPES.azi;
  return u <= 5 ? SHAPES.kucukazi : SHAPES.azi;
}

function ToothIcon({ n, lower, missing, size }: { n: number; lower: boolean; missing: boolean; size: number }) {
  const s = shapeOf(n);
  return (
    <svg className={`t-svg ${missing ? 'missing' : ''}`} width={(s.w / 60) * size} height={size} viewBox={`0 0 ${s.w} 60`} aria-hidden="true">
      <path d={s.d} transform={lower ? 'translate(0,60) scale(1,-1)' : undefined} />
    </svg>
  );
}

type Dentition = 'KALICI' | 'SUT';

/** M-02 · FDI diş şeması: gerçek diş şekilleri; durumlar yumuşak noktalar, plan içi boş halka. */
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
  const size = compact ? 46 : 58;
  const by = (t: number) => records.filter((r) => r.tooth === t);
  const row = (teeth: readonly number[], lower: boolean) => (
    <div className={`arch ${lower ? 'lower' : 'upper'}`}>
      {teeth.map((t, i) => {
        const rs = by(t);
        const now = rs.filter((r) => r.kind === 'MEVCUT');
        const plan = rs.filter((r) => r.kind === 'PLAN');
        const missing = now.some((r) => r.status === 'EKSIK' || r.status === 'CEKIM');
        const dots = [
          ...now.filter((r) => r.status !== 'EKSIK' && r.status !== 'CEKIM').map((r) => ({ c: DOT[r.status], plan: false })),
          ...plan.map(() => ({ c: 'var(--dot-plan)', plan: true })),
        ].slice(0, 4);
        const title = [`Diş ${t}`, ...now.map((r) => `Mevcut: ${recLabel(r)}`), ...plan.map((r) => `Plan: ${recLabel(r)}`)].join('\n');
        return (
          <button
            type="button"
            key={t}
            className={`tooth ${selected === t ? 'sel' : ''} ${i === teeth.length / 2 ? 'mid' : ''}`}
            onClick={() => onSelect(t)}
            title={title}
            aria-label={title.replace(/\n/g, ', ')}
            aria-pressed={selected === t}
          >
            <span className="t-num">{t}</span>
            <ToothIcon n={t} lower={lower} missing={missing} size={size} />
            <span className="t-dots" aria-hidden="true">
              {dots.map((d, j) => <i key={j} className={d.plan ? 'plan' : ''} style={d.plan ? undefined : { background: d.c }} />)}
            </span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className={`chart ${compact ? 'compact' : ''}`} role="group" aria-label="FDI diş şeması">
      <span className="label-caps">Üst çene</span>
      {row(set.upper, false)}
      <div className="occlusal" aria-hidden="true"><span>Sağ</span><span>Sol</span></div>
      {row(set.lower, true)}
      <span className="label-caps">Alt çene</span>
    </div>
  );
}

export function ChartLegend() {
  const items = [
    { l: 'Dolgu', c: 'var(--dot-dolgu)' }, { l: 'Çürük / kırık / apse', c: 'var(--dot-curuk)' }, { l: 'Kanal', c: 'var(--dot-kanal)' },
    { l: 'Kron / köprü / implant', c: 'var(--dot-kron)' }, { l: 'Taş / diğer', c: 'var(--dot-diger)' },
  ];
  return (
    <ul className="chart-legend">
      {items.map((x) => <li key={x.l}><i style={{ background: x.c }} />{x.l}</li>)}
      <li><i className="plan" />Plan (yapılacak)</li>
      <li><i className="missing" />Eksik diş</li>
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
      <section className="glass card chart-card">
        <div className="card-head">
          <div>
            <h2>Diş şeması</h2>
            <span className="muted">FDI numaralama · dişe dokunun</span>
          </div>
          <div className="seg" role="group" aria-label="Dişler">
            <button aria-pressed={dentition === 'KALICI'} onClick={() => setDentition('KALICI')}>Kalıcı</button>
            <button aria-pressed={dentition === 'SUT'} onClick={() => setDentition('SUT')}>Süt</button>
          </div>
        </div>
        {error && <div className="alert" role="alert">{error}</div>}
        <div className="chart-layout">
          <div className="chart-col">
            <div className="chart-scroll">
              {chart ? <ToothChart records={chart.records} selected={tooth} onSelect={setTooth} dentition={dentition} /> : <p className="muted">Şema yükleniyor…</p>}
            </div>
            <ChartLegend />
          </div>
          {tooth !== null ? (
            <ToothPanel patientId={patientId} tooth={tooth} onClose={() => setTooth(null)} onChanged={load} />
          ) : (
            <aside className="tooth-panel empty"><span className="label-caps">Seçili diş</span><p className="muted">Geçmişini, kayıtlarını ve görüntülerini görmek için bir dişe dokunun.</p></aside>
          )}
        </div>
      </section>

      <section className="glass card">
        <div className="card-head">
          <div><h2>Muayeneler</h2><span className="muted">{chart?.examinations.length ?? 0} kayıt</span></div>
          {can('seans:onayla') && <button className="btn primary" onClick={() => setExamining(true)}><Stethoscope size={16} strokeWidth={1.25} />Muayene ekle</button>}
        </div>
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
      </section>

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
    <Portal>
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
              {exam.records.map((r) => <RecordRow key={r.id} r={r} showTooth />)}
            </ul>
          )}
        </div>
      </div>
    </Portal>
  );
}

function RecordRow({ r, onClose, showTooth }: { r: ToothRecordView; onClose?(): void; showTooth?: boolean }) {
  return (
    <li className={`rec ${r.closedAt ? 'closed' : ''}`}>
      <i className={`rec-dot ${r.kind === 'PLAN' ? 'plan' : ''}`} style={r.kind === 'PLAN' ? undefined : { background: DOT[r.status] }} aria-hidden="true" />
      <span>
        <strong>{showTooth ? `${r.tooth} · ` : ''}{r.kind === 'PLAN' ? 'Plan: ' : ''}{recLabel(r)}</strong>
        {r.material && <small className="block">Malzeme: {r.material}</small>}
        {r.note && <small className="block muted">{r.note}</small>}
        <small className="block muted">{shortDay(r.at)} · {r.by}{r.closedAt ? ` · kapatıldı ${shortDay(r.closedAt)}` : ''}</small>
      </span>
      {onClose && !r.closedAt && <button className="text-link" onClick={onClose}>{r.kind === 'PLAN' ? 'Yapıldı' : 'Kapat'}</button>}
    </li>
  );
}

/** M-03 · Diş detayı (şema kartının sağında): açık kayıtlar, yeni kayıt, geçmiş ve bu dişin görüntüleri. */
function ToothPanel({ patientId, tooth, onClose, onChanged }: { patientId: string; tooth: number; onClose(): void; onChanged(): void }) {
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
    <aside className="tooth-panel" aria-label={`Diş ${tooth}`}>
      <header className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <span className="label-caps">Seçili diş</span>
          <h3 className="tooth-title">Diş {tooth}</h3>
        </div>
        <button className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
      </header>

      <section>
        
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
        <span className="label-caps">Görüntüler</span>
        {!images.length && <p className="muted">Bu dişe bağlı röntgen ya da fotoğraf yok.</p>}
        <div className="thumbs">
          {images.map((i) => <ImageThumb key={i.id} image={i} onOpen={() => setViewing([i])} />)}
        </div>
        {images.length > 1 && <button className="text-link" onClick={() => setViewing(images.slice(0, 2).reverse())}>Son iki tarihi karşılaştır</button>}
      </section>

      {closed.length > 0 && (
        <section>
          <span className="label-caps">Geçmiş</span>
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
    <Portal>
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
                  <li key={i} className="rec">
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
    </Portal>
  );
}

