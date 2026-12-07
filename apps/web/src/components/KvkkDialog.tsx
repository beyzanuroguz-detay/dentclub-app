import { Portal } from './Portal';
import type { PatientDetail } from '@dentclub/shared';
import { Eraser, X } from 'lucide-react';
import { type FormEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';

interface Props {
  patient: PatientDetail;
  onClose(): void;
  onSaved(p: PatientDetail): void;
}

/**
 * KVKK aydınlatma metni + açık rıza, imza ile (tablette parmakla, bilgisayarda fareyle).
 * Ticari ileti izni ayrı ve isteğe bağlıdır (İYS).
 * Metin taslaktır; kliniğin hukuk onaylı metniyle değiştirilecek.
 */
export function KvkkDialog({ patient, onClose, onSaved }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [signed, setSigned] = useState(false);
  const [read, setRead] = useState(false);
  const [explicit, setExplicit] = useState(false);
  const [marketing, setMarketing] = useState(patient.marketingConsent);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext('2d')!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(c).color;
  }, []);

  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = e.currentTarget.getContext('2d')!;
    ctx.beginPath();
    ctx.moveTo(...pos(e));
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext('2d')!;
    ctx.lineTo(...pos(e));
    ctx.stroke();
    setSigned(true);
  };
  const up = () => (drawing.current = false);
  const clear = () => {
    const c = canvas.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setSigned(false);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!read || !explicit) return setError('Aydınlatma metni okunmalı ve açık rıza işaretlenmeli.');
    if (!signed) return setError('Hastanın imzası gerekli.');
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.kvkkConsent(patient.id, { signature: canvas.current!.toDataURL('image/png'), marketingConsent: marketing }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Kaydedilemedi.');
      setBusy(false);
    }
  }

  const name = `${patient.firstName} ${patient.lastName}`;
  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="kv-title">
          <header>
            <h2 id="kv-title">KVKK onayı</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}

          <div className="kvkk-text" tabIndex={0} aria-label="Aydınlatma metni">
            <h3>Kişisel verilerin işlenmesine ilişkin aydınlatma metni</h3>
            <p>
              Dentclub Ağız ve Diş Sağlığı Polikliniği olarak, veri sorumlusu sıfatıyla; kimlik, iletişim, sağlık (anamnez, muayene,
              röntgen ve tedavi kayıtları) ve finans verilerinizi, sağlık hizmetinin sunulması, randevu ve tedavi süreçlerinin yürütülmesi,
              yasal yükümlülüklerin yerine getirilmesi ve faturalandırma amaçlarıyla, 6698 sayılı Kanun'un 5. ve 6. maddelerine uygun olarak işliyoruz.
            </p>
            <p>
              Verileriniz yalnız tedaviniz için gerekli olduğu ölçüde laboratuvar, anlaşmalı kurum ve yetkili kamu kurumlarıyla paylaşılır.
              Kanun'un 11. maddesindeki haklarınız için kliniğimize yazılı olarak başvurabilirsiniz.
            </p>
            <p className="muted">Taslak metin: kliniğin hukuk danışmanının onayladığı metinle değiştirilecek.</p>
          </div>

          <label className="check inline">
            <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />
            <span>{name} aydınlatma metnini okudu.</span>
          </label>
          <label className="check inline">
            <input type="checkbox" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} />
            <span>Sağlık verilerinin tedavi amacıyla işlenmesine <b>açık rıza</b> veriyor.</span>
          </label>
          <label className="check inline optional">
            <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
            <span>
              Kampanya ve bilgilendirme amaçlı SMS / e-posta almak istiyor <small className="muted">(isteğe bağlı, ayrı izin)</small>
            </span>
          </label>

          <div className="sig">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="muted">Hasta{patient.guardianName ? ` ya da velisi (${patient.guardianName})` : ''} burada imzalar</span>
              <button type="button" className="btn small" onClick={clear}><Eraser size={14} strokeWidth={1.5} />Temizle</button>
            </div>
            <canvas
              ref={canvas}
              className="sig-pad"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerLeave={up}
              aria-label="İmza alanı"
              role="img"
            />
          </div>

          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Daha sonra</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Onayı kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}
