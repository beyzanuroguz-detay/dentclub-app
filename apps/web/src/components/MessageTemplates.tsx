import { Select } from './ui';
import {
  adIssues, MARKETING_EVENTS, MESSAGE_CHANNELS, MESSAGE_EVENTS, MESSAGE_VARIABLES, renderMessage, SMS_SEGMENT,
  type ChannelSettings, type MessageChannel, type MessageEvent, type MessageTemplate,
} from '@dentclub/shared';
import { Pencil, Plus, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { Portal } from './Portal';

const SAMPLE = { hasta: 'Ayşe Yılmaz', tarih: '12.01.2027', saat: '10:30' };

/** Ayarlar > Mesaj şablonları ve kanallar (X-05). Gönderim sağlayıcısı DENT-16 ile bağlanır. */
export function MessageTemplates() {
  const [list, setList] = useState<MessageTemplate[] | null>(null);
  const [ch, setCh] = useState<ChannelSettings | null>(null);
  const [edit, setEdit] = useState<MessageTemplate | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.messageTemplates().then(setList, (e) => setError(e.message));
  useEffect(() => {
    load();
    api.channels().then(setCh, (e) => setError(e.message));
  }, []);
  return (
    <>
      {ch && <Channels initial={ch} onSaved={setCh} />}
      <div className="glass card">
        <div className="card-head">
          <div>
            <h2>Mesaj şablonları</h2>
            <span className="muted">Doğum günü ve kampanya ticari iletidir; yalnız İYS izni olan hastaya gider.</span>
          </div>
          <button className="btn primary small" onClick={() => setEdit('new')}><Plus size={14} strokeWidth={1.5} />Şablon ekle</button>
        </div>
        {error && <div className="alert" role="alert">{error}</div>}
        <ul className="tpl-list">
          {list?.map((t) => (
            <li key={t.id}>
              <div>
                <strong>{t.title}</strong> <span className="badge tiny">{MESSAGE_CHANNELS[t.channel]}</span>
                <small className="muted block">{MESSAGE_EVENTS[t.event]} · {renderMessage(t.body, { ...SAMPLE, klinik: ch?.clinicName ?? 'Dentclub' }).slice(0, 110)}…</small>
              </div>
              <span className={`badge tiny ${t.active ? 'ok' : 'warn'}`}>{t.active ? 'Aktif' : 'Pasif'}</span>
              <button className="icon-btn small plain" onClick={() => setEdit(t)} aria-label={`${t.title} düzenle`}><Pencil size={14} strokeWidth={1.5} /></button>
            </li>
          ))}
        </ul>
        {edit && <TemplateDialog initial={edit === 'new' ? null : edit} clinic={ch?.clinicName ?? 'Dentclub'} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      </div>
    </>
  );
}

function Channels({ initial, onSaved }: { initial: ChannelSettings; onSaved(c: ChannelSettings): void }) {
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMsg(null);
    try {
      const r = await api.saveChannels(v);
      setV(r);
      onSaved(r);
      setMsg('Kanal ayarları kaydedildi.');
    } catch (err) {
      if (err instanceof ApiError) setErrors(Object.fromEntries(err.fields.map((f) => [f.field, f.message])));
      else setMsg('Kaydedilemedi.');
    }
    setBusy(false);
  }
  const row = (key: 'sms' | 'whatsapp' | 'eposta', label: string, field: string, fieldLabel: string, placeholder: string) => {
    const c = v[key] as Record<string, string | boolean>;
    return (
      <div className={`channel-row ${c.enabled ? '' : 'off'}`}>
        <label className="check inline"><input type="checkbox" checked={!!c.enabled} onChange={(e) => setV({ ...v, [key]: { ...c, enabled: e.target.checked } })} /><span>{label}</span></label>
        <div className="field">
          <label htmlFor={`ch-${key}`}>{fieldLabel}</label>
          <input id={`ch-${key}`} value={String(c[field] ?? '')} placeholder={placeholder} onChange={(e) => setV({ ...v, [key]: { ...c, [field]: e.target.value } })} />
          {errors[`${key}.${field}`] && <span className="err">{errors[`${key}.${field}`]}</span>}
        </div>
      </div>
    );
  };
  return (
    <form className="glass card" onSubmit={submit} noValidate>
      <div className="card-head">
        <div>
          <h2>Kanallar</h2>
          <span className="muted">Hangi kanaldan mesaj gideceğini ve hatırlatma zamanını belirleyin.</span>
        </div>
        <button className="btn primary small" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      </div>
      {msg && <div className="ok-note" role="status">{msg}</div>}
      <div className="grid2">
        <div className="field">
          <label htmlFor="ch-name">Klinik adı (mesajlarda {'{klinik}'})</label>
          <input id="ch-name" value={v.clinicName} onChange={(e) => setV({ ...v, clinicName: e.target.value })} />
          {errors.clinicName && <span className="err">{errors.clinicName}</span>}
        </div>
        <div className="field">
          <label htmlFor="ch-h">Randevu hatırlatma (saat önce)</label>
          <input id="ch-h" type="number" min={1} max={72} value={v.reminderHours} onChange={(e) => setV({ ...v, reminderHours: Number(e.target.value) })} />
          {errors.reminderHours && <span className="err">{errors.reminderHours}</span>}
        </div>
      </div>
      <div className="channel-grid">
        {row('sms', 'SMS', 'sender', 'Gönderici başlığı (en fazla 11)', 'DENTCLUB')}
        {row('whatsapp', 'WhatsApp', 'number', 'İşletme numarası', '0532 000 00 00')}
        {row('eposta', 'E-posta', 'from', 'Gönderen adresi', 'bilgi@dentclub.com.tr')}
      </div>
    </form>
  );
}

function TemplateDialog({ initial, clinic, onClose, onSaved }: { initial: MessageTemplate | null; clinic: string; onClose(): void; onSaved(): void }) {
  const [event, setEvent] = useState<MessageEvent>(initial?.event ?? 'RANDEVU_HATIRLATMA');
  const [channel, setChannel] = useState<MessageChannel>(initial?.channel ?? 'SMS');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [active, setActive] = useState(initial?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const preview = renderMessage(body, { ...SAMPLE, klinik: clinic });
  const segments = Math.max(1, Math.ceil(preview.length / SMS_SEGMENT));

  function insert(k: string) {
    const el = ta.current;
    const at = el?.selectionStart ?? body.length;
    setBody(body.slice(0, at) + `{${k}}` + body.slice(el?.selectionEnd ?? at));
    requestAnimationFrame(() => el?.focus());
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      await api.saveMessageTemplate({ event, channel, title, body, active }, initial?.id);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(Object.fromEntries(err.fields.map((f) => [f.field, f.message])));
        setError(err.message);
      } else setError('Kaydedilemedi.');
      setBusy(false);
    }
  }
  return (
    <Portal>
      <div className="dialog-back sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog sheet-panel" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="mt-title" noValidate>
          <header>
            <h2 id="mt-title">{initial ? 'Şablonu düzenle' : 'Yeni mesaj şablonu'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="grid2">
            <div className="field">
              <label htmlFor="mt-e">Ne zaman</label>
              <Select id="mt-e" value={event} onChange={(e) => setEvent(e.target.value as MessageEvent)}>
                {Object.entries(MESSAGE_EVENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </div>
            <div className="field">
              <label htmlFor="mt-c">Kanal</label>
              <Select id="mt-c" value={channel} onChange={(e) => setChannel(e.target.value as MessageChannel)}>
                {Object.entries(MESSAGE_CHANNELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </div>
          </div>
          {MARKETING_EVENTS.includes(event) && <p className="muted small">Ticari ileti: yalnız ticari ileti izni (İYS) olan hastalara gönderilir.</p>}
          <div className="field"><label htmlFor="mt-t">Başlık</label><input id="mt-t" value={title} onChange={(e) => setTitle(e.target.value)} />{errors.title && <span className="err">{errors.title}</span>}</div>
          <div className="field">
            <label htmlFor="mt-b">Mesaj</label>
            <div className="var-chips">
              {Object.entries(MESSAGE_VARIABLES).map(([k, l]) => <button key={k} type="button" className="chip" title={l} onClick={() => insert(k)}>{`{${k}}`}</button>)}
            </div>
            <textarea id="mt-b" ref={ta} rows={5} value={body} onChange={(e) => setBody(e.target.value)} />
            {errors.body && <span className="err">{errors.body}</span>}
            {adIssues(body).map((m) => <span key={m} className="err">Reklam yasağı: {m}</span>)}
          </div>
          <div className="msg-preview">
            <small className="muted">Önizleme{channel === 'SMS' ? ` · ${preview.length} karakter · ${segments} SMS` : ''}</small>
            <p>{preview || '—'}</p>
          </div>
          <label className="check inline"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>Aktif</span></label>
          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}
