import { DateInput, Select } from './ui';
import { Portal } from './Portal';
import {
  IMAGE_KINDS,
  IMAGE_MAX_BYTES,
  IMAGE_MIME,
  IMAGE_SOURCES,
  type ImageKind,
  type ImageSource,
  type PatientImageView,
} from '@dentclub/shared';
import { Camera, Columns2, Contrast, Plus, Sun, Upload, X, ZoomIn, ZoomOut } from 'lucide-react';
import { type FormEvent, type PointerEvent as RPointerEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { clinicDate, shortDay } from '../format';
import { useSession } from '../session';
import './dental.css';

/** Görüntüyü yetkili istekle alır, sayfa kapanınca belleği bırakır. */
function useBlobUrl(id: string) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let u: string | null = null;
    let live = true;
    api.imageBlob(id).then(
      (b) => {
        u = URL.createObjectURL(b);
        if (live) setUrl(u);
        else URL.revokeObjectURL(u);
      },
      () => live && setErr(true),
    );
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [id]);
  return { url, err };
}

const day = (d: string) => shortDay(`${d}T12:00:00+03:00`);

export function ImageThumb({ image, onOpen, selected, onSelect }: { image: PatientImageView; onOpen(): void; selected?: boolean; onSelect?(): void }) {
  const { url, err } = useBlobUrl(image.id);
  return (
    <figure className={`thumb ${selected ? 'sel' : ''}`}>
      <button type="button" className="thumb-img" onClick={onOpen} aria-label={`${IMAGE_KINDS[image.kind]}, ${day(image.takenAt)} — büyüt`}>
        {url ? <img src={url} alt="" /> : <span className="muted">{err ? 'Açılamadı' : 'Yükleniyor…'}</span>}
      </button>
      <figcaption>
        <strong>{IMAGE_KINDS[image.kind]}</strong>
        <small className="muted block">{day(image.takenAt)}{image.teeth.length ? ` · ${image.teeth.join(', ')}` : ''}</small>
        {onSelect && (
          <label className="check inline cmp">
            <input type="checkbox" checked={!!selected} onChange={onSelect} />
            <span>Karşılaştır</span>
          </label>
        )}
      </figcaption>
    </figure>
  );
}

/** Tek görüntü ya da iki tarihin yan yana karşılaştırması; parlaklık/kontrast röntgen okumayı kolaylaştırır. */
export function ImageViewer({ images, onClose }: { images: PatientImageView[]; onClose(): void }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const panes = useRef<HTMLDivElement>(null);
  const [bright, setBright] = useState(100);
  const [contrast, setContrast] = useState(100);
  const sorted = [...images].sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  useEffect(() => {
    // Esc yalnız görüntüleyiciyi kapatır, arkadaki drawer açık kalır
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  }, [onClose]);
  useEffect(() => {
    // Fare tekerleği ile yakınlaştırma (pasif olmayan dinleyici: sayfa kaymasın)
    const el = panes.current;
    if (!el) return;
    const w = (e: WheelEvent) => { e.preventDefault(); setZoom((z) => Math.min(4, Math.max(0.5, +(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)).toFixed(2)))); };
    el.addEventListener('wheel', w, { passive: false });
    return () => el.removeEventListener('wheel', w);
  }, []);
  const down = (e: RPointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; };
  const move = (e: RPointerEvent) => { const d = drag.current; if (d) setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }); };
  const reset = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  return (
    <Portal>
    <div className="viewer" role="dialog" aria-modal="true" aria-label={sorted.length > 1 ? 'Görüntü karşılaştırma' : 'Görüntü'}>
      <div className="viewer-bar">
        <strong>{sorted.length > 1 ? `Karşılaştırma: ${day(sorted[0].takenAt)} → ${day(sorted[1].takenAt)}` : IMAGE_KINDS[sorted[0].kind]}</strong>
        <div className="row">
          <button className="icon-btn small" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Uzaklaştır"><ZoomOut size={16} strokeWidth={1.5} /></button>
          <span className="num">%{Math.round(zoom * 100)}</span>
          <button className="icon-btn small" onClick={() => setZoom((z) => Math.min(4, z + 0.25))} aria-label="Yakınlaştır"><ZoomIn size={16} strokeWidth={1.5} /></button>
          <label className="slider"><Sun size={14} strokeWidth={1.5} aria-hidden="true" /><span className="sr-only">Parlaklık</span><input type="range" min={50} max={200} value={bright} onChange={(e) => setBright(Number(e.target.value))} /></label>
          <label className="slider"><Contrast size={14} strokeWidth={1.5} aria-hidden="true" /><span className="sr-only">Kontrast</span><input type="range" min={50} max={250} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} /></label>
          <button className="btn small" onClick={() => { reset(); setBright(100); setContrast(100); }}>Sıfırla</button>
          <button className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
        </div>
      </div>
      <div ref={panes} className={`viewer-panes n${sorted.length}`} onPointerDown={down} onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)} onDoubleClick={reset} title="Tekerlek: yakınlaştır · Sürükle: kaydır · Çift tık: sıfırla">
        {sorted.map((i) => <Pane key={i.id} image={i} style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, filter: `brightness(${bright}%) contrast(${contrast}%)` }} />)}
      </div>
    </div>
    </Portal>
  );
}

function Pane({ image, style }: { image: PatientImageView; style: React.CSSProperties }) {
  const { url } = useBlobUrl(image.id);
  return (
    <figure className="pane">
      <div className="pane-img">{url ? <img src={url} alt={`${IMAGE_KINDS[image.kind]} ${day(image.takenAt)}`} style={style} /> : <span className="muted">Yükleniyor…</span>}</div>
      <figcaption>
        <strong>{day(image.takenAt)}</strong> · {IMAGE_KINDS[image.kind]} · {IMAGE_SOURCES[image.source]}
        {image.teeth.length > 0 && ` · diş ${image.teeth.join(', ')}`}
        {image.note && <small className="block">{image.note}</small>}
      </figcaption>
    </figure>
  );
}

/** M-04 · Hastanın tüm görüntüleri: süz, yükle, iki tarihi karşılaştır. */
export function ImagesTab({ patientId }: { patientId: string }) {
  const { can } = useSession();
  const [list, setList] = useState<PatientImageView[] | null>(null);
  const [kind, setKind] = useState<ImageKind | 'HEPSI'>('HEPSI');
  const [tooth, setTooth] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [viewing, setViewing] = useState<PatientImageView[] | null>(null);
  const [uploading, setUploading] = useState<false | 'dosya' | 'kamera'>(false);
  const toothNum = /^\d{2}$/.test(tooth) ? Number(tooth) : undefined;
  const load = () => api.images(patientId, toothNum).then(setList);
  useEffect(() => {
    load();
  }, [patientId, toothNum]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = list?.filter((i) => kind === 'HEPSI' || i.kind === kind) ?? [];
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-1), id]));

  return (
    <div className="glass card images-card">
      <div className="card-head">
        <div>
          <h2>Röntgen ve fotoğraflar</h2>
          <span className="muted">{list ? `${list.length} görüntü` : 'Yükleniyor…'} · karşılaştırmak için iki görüntü seçin</span>
        </div>
        <div className="row">
          <button className="btn small" disabled={picked.length !== 2} onClick={() => setViewing(list!.filter((i) => picked.includes(i.id)))}><Columns2 size={14} strokeWidth={1.5} />Karşılaştır</button>
          {can('hasta:yaz') && <button className="btn small" onClick={() => setUploading('kamera')}><Camera size={14} strokeWidth={1.5} />Fotoğraf çek</button>}
          {can('hasta:yaz') && <button className="btn primary small" onClick={() => setUploading('dosya')}><Upload size={14} strokeWidth={1.5} />Görüntü yükle</button>}
        </div>
      </div>
      <div className="list-tools">
        <div className="seg" role="group" aria-label="Tür">
          <button aria-pressed={kind === 'HEPSI'} onClick={() => setKind('HEPSI')}>Tümü</button>
          {(Object.keys(IMAGE_KINDS) as ImageKind[]).map((k) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{IMAGE_KINDS[k]}</button>)}
        </div>
        <div className="field tooth-filter">
          <label htmlFor="img-tooth" className="sr-only">Diş numarası</label>
          <input id="img-tooth" value={tooth} onChange={(e) => setTooth(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="Diş no (ör. 36)" inputMode="numeric" />
        </div>
      </div>
      {list && !shown.length && <p className="muted">Bu süzgeçte görüntü yok.</p>}
      <div className="thumbs big">
        {shown.map((i) => <ImageThumb key={i.id} image={i} onOpen={() => setViewing([i])} selected={picked.includes(i.id)} onSelect={() => toggle(i.id)} />)}
      </div>
      {viewing && <ImageViewer images={viewing} onClose={() => setViewing(null)} />}
      {uploading && (
        <UploadDialog
          patientId={patientId}
          camera={uploading === 'kamera'}
          onClose={() => setUploading(false)}
          onSaved={() => {
            setUploading(false);
            load();
          }}
        />
      )}
    </div>
  );
}

/** Bir ya da birden çok görüntüyü aynı bilgilerle yükler; tablet/telefonda kamerayı doğrudan açar. */
function UploadDialog({ patientId, camera, onClose, onSaved }: { patientId: string; camera?: boolean; onClose(): void; onSaved(): void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [kind, setKind] = useState<ImageKind>(camera ? 'FOTO' : 'PANORAMIK');
  const [source, setSource] = useState<ImageSource>(camera ? 'KAMERA' : 'MYRAY_X6');
  const [teeth, setTeeth] = useState('');
  const [takenAt, setTakenAt] = useState(clinicDate());
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const cam = useRef<HTMLInputElement>(null);
  // Tablet/telefon: sistem kamerası (capture). Masaüstü: bilgisayar kamerası (getUserMedia), yoksa dosya seçici.
  const webcam = !!camera && !isTouch() && !!navigator.mediaDevices?.getUserMedia;
  const [shooting, setShooting] = useState(webcam);

  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f));
    setPreviews(u);
    return () => u.forEach((x) => URL.revokeObjectURL(x));
  }, [files]);
  useEffect(() => {
    // Kamera modunda diyalog açılır açılmaz kamera başlar
    if (camera && !webcam) cam.current?.click();
  }, [camera, webcam]);

  const pick = (list: FileList | File[] | null | undefined) => {
    setErrors({});
    const add = Array.from(list ?? []);
    if (!add.length) return;
    if (add.some((f) => !(IMAGE_MIME as readonly string[]).includes(f.type))) return setErrors({ file: 'Yalnız JPG, PNG ya da WEBP. Cihaz yazılımından bu biçimde dışa aktarın.' });
    if (add.some((f) => f.size > IMAGE_MAX_BYTES)) return setErrors({ file: 'Dosya 25 MB sınırını aşıyor.' });
    setFiles((p) => [...p, ...add]);
  };
  const changeKind = (k: ImageKind) => {
    setKind(k);
    if (k === 'FOTO') setSource('KAMERA');
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!files.length) return setErrors({ file: 'Dosya seçin ya da fotoğraf çekin.' });
    const nums = teeth.split(/[\s,;]+/).filter(Boolean).map(Number);
    // Yüklenen dosyayı listeden düşür: hata olursa kalanlar yeniden denenebilir
    for (let i = 0; i < files.length; i++) {
      setBusy(files.length > 1 ? `${i + 1}/${files.length} yükleniyor…` : 'Yükleniyor…');
      try {
        await api.uploadImage(patientId, files[i], { kind, source, teeth: nums, takenAt, note: note || null });
      } catch (x) {
        setFiles((p) => p.slice(i));
        setErrors(x instanceof ApiError ? { _: x.message, ...Object.fromEntries(x.fields.map((f) => [f.field, f.message])) } : { _: 'Yüklenemedi.' });
        setBusy(null);
        return;
      }
    }
    onSaved();
  }

  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="up-title">
          <header>
            <h2 id="up-title">{camera ? 'Fotoğraf çek' : 'Görüntü yükle'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          <p className="muted" style={{ margin: 0 }}>{camera ? 'Birden çok açıdan çekebilirsiniz; hepsi aynı bilgilerle kaydedilir.' : 'Myray X6 ya da Woodpecker yazılımından görüntüyü JPG/PNG olarak dışa aktarıp buraya bırakın. Birden çok dosya seçilebilir.'}</p>
          {errors._ && <div className="alert" role="alert">{errors._}</div>}
          <input ref={cam} type="file" hidden multiple={!camera} accept={camera ? 'image/*' : IMAGE_MIME.join(',')} capture={camera ? 'environment' : undefined} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
          {shooting ? (
            <Webcam
              onShot={(f) => { pick([f]); setShooting(false); }}
              onCancel={() => setShooting(false)}
              onFail={() => { setShooting(false); setErrors({ file: 'Kamera açılamadı. İzin verin ya da dosya seçin.' }); }}
            />
          ) : files.length > 0 ? (
            <div className="up-list">
              {previews.map((u, i) => (
                <figure key={u} className="up-item">
                  <img src={u} alt={`Seçilen görüntü ${i + 1}`} />
                  <button type="button" className="icon-btn small" onClick={() => setFiles((p) => p.filter((_, j) => j !== i))} aria-label={`Görüntü ${i + 1} çıkar`} disabled={!!busy}><X size={14} strokeWidth={1.5} /></button>
                </figure>
              ))}
              <button type="button" className="up-add" onClick={() => (webcam ? setShooting(true) : cam.current?.click())} disabled={!!busy}>{camera ? <Camera size={18} strokeWidth={1.5} /> : <Plus size={18} strokeWidth={1.5} />}<span>{camera ? 'Bir tane daha çek' : 'Ekle'}</span></button>
            </div>
          ) : (
            <label
              className="drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                pick(e.dataTransfer.files);
              }}
            >
              <input type="file" multiple accept={camera ? 'image/*' : IMAGE_MIME.join(',')} capture={camera ? 'environment' : undefined} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
              <span>{camera ? <Camera size={20} strokeWidth={1.5} aria-hidden="true" /> : <Upload size={20} strokeWidth={1.5} aria-hidden="true" />}<br />{camera && !webcam ? 'Kamerayı açmak için dokunun' : 'Dosyaları sürükleyin ya da seçin'}</span>
            </label>
          )}
          {errors.file && <span className="err">{errors.file}</span>}
          <div className="grid2">
            <div className="field">
              <label htmlFor="up-kind">Tür</label>
              <Select id="up-kind" value={kind} onChange={(e) => changeKind(e.target.value as ImageKind)}>
                {(Object.keys(IMAGE_KINDS) as ImageKind[]).map((k) => <option key={k} value={k}>{IMAGE_KINDS[k]}</option>)}
              </Select>
            </div>
            <div className="field">
              <label htmlFor="up-src">Kaynak</label>
              <Select id="up-src" value={source} onChange={(e) => setSource(e.target.value as ImageSource)}>
                {(Object.keys(IMAGE_SOURCES) as ImageSource[]).map((k) => <option key={k} value={k}>{IMAGE_SOURCES[k]}</option>)}
              </Select>
            </div>
            <div className="field">
              <label htmlFor="up-date">Çekim tarihi</label>
              <DateInput id="up-date" value={takenAt} max={clinicDate()} onChange={(e) => setTakenAt(e.target.value)} />
              {errors.takenAt && <span className="err">{errors.takenAt}</span>}
            </div>
            <div className="field">
              <label htmlFor="up-teeth">Dişler (FDI, virgülle; panoramikte boş)</label>
              <input id="up-teeth" value={teeth} onChange={(e) => setTeeth(e.target.value)} placeholder="Ör. 36, 37" />
              {errors.teeth && <span className="err">{errors.teeth}</span>}
            </div>
          </div>
          <div className="field">
            <label htmlFor="up-note">Not (isteğe bağlı)</label>
            <input id="up-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={!!busy}>{busy ?? (files.length > 1 ? `${files.length} görüntüyü kaydet` : 'Kaydet')}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}

function isTouch() {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** Masaüstünde bilgisayara bağlı kamera (ya da ağız içi USB kamera) ile çekim. */
function Webcam({ onShot, onCancel, onFail }: { onShot(f: File): void; onCancel(): void; onFail(): void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let live = true;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false }).then(
      (s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      },
      () => live && onFail(),
    );
    return () => {
      live = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const shoot = () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob((b) => b && onShot(new File([b], `foto-${Date.now()}.jpg`, { type: 'image/jpeg' })), 'image/jpeg', 0.92);
  };
  return (
    <div className="webcam">
      <video ref={video} autoPlay playsInline muted onLoadedMetadata={() => setReady(true)} />
      <div className="row" style={{ justifyContent: 'center' }}>
        <button type="button" className="btn small" onClick={onCancel}>Vazgeç</button>
        <button type="button" className="btn primary small" onClick={shoot} disabled={!ready}><Camera size={14} strokeWidth={1.5} />Çek</button>
      </div>
    </div>
  );
}
