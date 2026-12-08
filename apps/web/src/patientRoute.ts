/**
 * Hasta çekmecesinin adresi: ?hasta=<id>&sekme=<sekme>. Hash (#takvim …) olduğu gibi kalır,
 * böylece çekmece açıkken arkadaki ekran değişmez, link paylaşılır ve geri tuşu çekmeceyi kapatır.
 */
import type { AppointmentView } from '@dentclub/shared';
import { useEffect, useState } from 'react';

export interface PatientTarget {
  id: string;
  tab: string | null;
  /** Takvim ya da Genel Bakış'tan açıldıysa o randevu. */
  appointment: AppointmentView | null;
}

const EVENT = 'dentclub:patient';
const CHANGED = 'dentclub:changed';

export function parsePatient(search: string): { id: string; tab: string | null } | null {
  const q = new URLSearchParams(search);
  const id = q.get('hasta');
  return id ? { id, tab: q.get('sekme') } : null;
}

export function patientSearch(search: string, target: { id: string; tab?: string | null } | null): string {
  const q = new URLSearchParams(search);
  q.delete('hasta');
  q.delete('sekme');
  if (target) {
    q.set('hasta', target.id);
    if (target.tab) q.set('sekme', target.tab);
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** #hastalar/<id>/<sekme> biçimindeki eski bağlantılar (bildirimler) çekmeceye çevrilir. */
export function parseLegacyLink(link: string): { id: string; tab: string | null } | null {
  const [section, id, tab] = link.replace(/^#/, '').split('/');
  return section === 'hastalar' && id ? { id, tab: tab ?? null } : null;
}

const url = (search: string, hash = location.hash) => `${location.pathname}${search}${hash}`;
const emit = () => dispatchEvent(new Event(EVENT));

export function openPatient(id: string, tab?: string | null, appointment?: AppointmentView) {
  const open = parsePatient(location.search);
  const state = { drawer: open ? history.state?.drawer === true : true, appointment: appointment ?? null };
  const next = url(patientSearch(location.search, { id, tab }));
  if (open) history.replaceState(state, '', next);
  else history.pushState(state, '', next);
  emit();
}

export function setPatientTab(tab: string) {
  const open = parsePatient(location.search);
  if (!open) return;
  history.replaceState(history.state, '', url(patientSearch(location.search, { id: open.id, tab })));
  emit();
}

export function setPatientAppointment(appointment: AppointmentView) {
  history.replaceState({ ...history.state, appointment }, '', location.href);
  emit();
}

export function closePatient() {
  // Çekmeceyi biz açtıysak geri gideriz; paylaşılan linkle gelindiyse yalnız adresi temizleriz.
  if (history.state?.drawer) history.back();
  else {
    history.replaceState(null, '', url(patientSearch(location.search, null)));
    emit();
  }
}

export function redirectLegacy(link: string): boolean {
  const target = parseLegacyLink(link);
  if (!target) return false;
  history.replaceState(null, '', url(patientSearch(location.search, target), '#hastalar'));
  dispatchEvent(new HashChangeEvent('hashchange'));
  emit();
  return true;
}

const read = (): PatientTarget | null => {
  const p = parsePatient(location.search);
  return p ? { ...p, appointment: history.state?.appointment ?? null } : null;
};

export function usePatientTarget(): PatientTarget | null {
  const [target, setTarget] = useState(read);
  useEffect(() => {
    const on = () => setTarget(read());
    addEventListener('popstate', on);
    addEventListener(EVENT, on);
    return () => {
      removeEventListener('popstate', on);
      removeEventListener(EVENT, on);
    };
  }, []);
  return target;
}

/** Çekmecede veri değişince arkadaki liste yenilenir. */
export const notifyChanged = () => dispatchEvent(new Event(CHANGED));

export function useDataVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const on = () => setV((x) => x + 1);
    addEventListener(CHANGED, on);
    return () => removeEventListener(CHANGED, on);
  }, []);
  return v;
}
