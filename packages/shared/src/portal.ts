import type { AppointmentStatus, PlanStatus } from './api';

/** Hasta portalı (DENT-20, HP-01…HP-07). Hastanın gördüğü her şey buradaki tiplerle sınırlıdır: fiyat yok. */

/** SMS giriş kodu kuralları. */
export const PORTAL_OTP = { haneler: 6, gecerlilikDk: 5, denemeHakki: 5, tekrarSn: 60 } as const;

/** Telefonu 10 haneye indirir (5XX…). Geçersizse null. */
export function normPhone(v: string): string | null {
  const d = v.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '');
  return /^5\d{9}$/.test(d) ? d : null;
}

export const REQUEST_PARTS = { SABAH: 'Sabah (09–12)', OGLE: 'Öğle (12–15)', AKSAM: 'Akşam (15–19)' } as const;
export type RequestPart = keyof typeof REQUEST_PARTS;
export type RequestStatus = 'BEKLIYOR' | 'RANDEVU' | 'RED';
export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = { BEKLIYOR: 'Bekliyor', RANDEVU: 'Randevu verildi', RED: 'Kapatıldı' };

/** Online randevu talebi. Girişsiz (web sitesi) gönderimde ad ve telefon zorunludur. */
export interface AppointmentRequestInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  procedureTypeId: string | null;
  preferredDate: string;
  part: RequestPart;
  note: string;
}
export interface AppointmentRequestView {
  id: string;
  name: string;
  phone: string;
  patientId: string | null;
  procedure: string | null;
  preferredDate: string;
  part: RequestPart;
  note: string;
  status: RequestStatus;
  createdAt: string;
}

export interface PortalAppointment {
  id: string;
  startsAt: string;
  doctor: string;
  procedure: string | null;
  status: AppointmentStatus;
  /** Gelecekte ve PLANLANDI/ONAYLANDI ise hasta onaylayabilir ya da erteleme isteyebilir. */
  canAnswer: boolean;
}

export interface PortalHome {
  patient: { id: string; firstName: string; lastName: string; minor: boolean };
  clinicName: string;
  appointments: PortalAppointment[];
  requests: AppointmentRequestView[];
  procedures: { id: string; name: string }[];
  /** Yapılacaklar: anamnez güncel değil, imza bekleyen onam sayısı. */
  todo: { anamnesis: boolean; consents: number };
}

/** Fiyatsız tedavi planı. */
export interface PortalPlan {
  id: string;
  title: string;
  status: PlanStatus;
  doctor: string;
  options: { id: string; label: string; title: string; chosen: boolean; items: { tooth: number | null; name: string; qty: number; stage: number; sessions: number; note: string | null }[] }[];
}

export interface PortalConsentTodo {
  templateId: string;
  kind: 'GENEL' | 'ISLEM';
  title: string;
  body: string;
  items: { planItemId: string; tooth: number | null; name: string }[];
}
export interface PortalConsents {
  pending: PortalConsentTodo[];
  signed: { id: string; title: string; signedAt: string }[];
}
export interface PortalConsentInput {
  templateId: string;
  planItemIds: string[];
  signerName: string;
  signerRelation: 'HASTA' | 'VELI' | 'VASI';
  signature: string;
}

/** Tedavi sonrası bilgilendirme: imzalı işlem onamlarının "işlem sonrası" metinleri. */
export interface PortalAftercare {
  title: string;
  text: string;
  date: string;
  teeth: number[];
}
