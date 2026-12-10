import type { NotificationPage } from '@dentclub/shared';
import { Bell, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDismiss } from './useDismiss';
import { api, IS_DEMO } from '../api';
import { openPatient, parseLegacyLink } from '../patientRoute';

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  return m < 60 ? `${Math.max(m, 1)} dk önce` : m < 1440 ? `${Math.round(m / 60)} sa önce` : `${Math.round(m / 1440)} gün önce`;
};

/** Üst çubukta bildirim zili (DENT-13): hasta geldi, yeni randevu, iptal, seans onayı. Dakikada bir yenilenir. */
export function NotificationBell() {
  const [page, setPage] = useState<NotificationPage | null>(null);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(wrap, open, close);
  const [push, setPush] = useState<string | null>(null);

  useEffect(() => {
    const load = () => api.notifications().then(setPage, () => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (open) pushState().then(setPush);
  }, [open]);

  const go = async (id: string, link: string | null) => {
    setPage(await api.readNotifications([id]));
    setOpen(false);
    if (!link) return;
    const patient = parseLegacyLink(link);
    if (patient) openPatient(patient.id, patient.tab);
    else location.hash = link;
  };

  return (
    <div className="bell" ref={wrap}>
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Bildirimler" aria-expanded={open}>
        <Bell size={17} strokeWidth={1.5} />
        {!!page?.unread && <i className="bell-n">{page.unread}</i>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Bildirimler">
          <div className="bell-head">
            <strong>Bildirimler</strong>
            <span className="row">
              {!!page?.unread && <button className="link" onClick={async () => setPage(await api.readNotifications())}>Tümünü okundu say</button>}
              <button type="button" className="icon-btn small plain" onClick={close} aria-label="Kapat"><X size={16} strokeWidth={1.25} /></button>
            </span>
          </div>
          {push && (
            <div className="bell-push">
              <small>{push}</small>
              {push === OFF && <button className="btn small" onClick={async () => setPush(await enablePush())}>Telefonda aç</button>}
            </div>
          )}
          {!page?.items.length && <p className="muted">Bildirim yok.</p>}
          {page?.items.map((n) => (
            <button key={n.id} className={`bell-item${n.readAt ? '' : ' unread'}`} onClick={() => go(n.id, n.link)}>
              <strong>{n.title}</strong>
              <small>{n.body}</small>
              <small className="muted">{ago(n.createdAt)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const OFF = 'Telefon bildirimleri kapalı.';
async function pushState(): Promise<string> {
  if (IS_DEMO) return 'Önizlemede telefona bildirim gönderilmez.';
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'Tarayıcı telefon bildirimini desteklemiyor (iPhone’da önce “Ana Ekrana Ekle”).';
  const { publicKey } = await api.pushKey().catch(() => ({ publicKey: null }));
  if (!publicKey) return 'Sunucuda bildirim anahtarı (VAPID) tanımlı değil.';
  const reg = await navigator.serviceWorker.ready;
  return (await reg.pushManager.getSubscription()) ? 'Telefon bildirimleri açık.' : OFF;
}
async function enablePush(): Promise<string> {
  try {
    if ((await Notification.requestPermission()) !== 'granted') return 'Bildirim izni verilmedi.';
    const { publicKey } = await api.pushKey();
    const reg = await navigator.serviceWorker.ready;
    const key = Uint8Array.from(atob(publicKey!.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await api.pushSubscribe(sub.toJSON());
    return 'Telefon bildirimleri açık.';
  } catch (e) {
    return `Açılamadı: ${(e as Error).message}`;
  }
}
