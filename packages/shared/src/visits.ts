import type { Named } from './api';

/**
 * DENT-64: muayene bazlı ödeme durumu. Her muayenenin ücreti (bağlı onaylı planların toplamı),
 * ödemesi ve kalan borcu ayrı izlenir; yeni muayene önceki muayenenin durumunu devralmaz.
 */
export type ExamPayStatus = 'UCRET_YOK' | 'BEKLENIYOR' | 'KISMI' | 'TAMAM';
export const EXAM_PAY_STATUS: Record<ExamPayStatus, string> = {
  UCRET_YOK: 'Ücret belirlenmedi',
  BEKLENIYOR: 'Ödeme bekleniyor',
  KISMI: 'Kısmi ödeme',
  TAMAM: 'Ödemeler tamam',
};

export function examPayStatus(totalKurus: number, paidKurus: number): ExamPayStatus {
  if (totalKurus <= 0) return 'UCRET_YOK';
  if (paidKurus <= 0) return 'BEKLENIYOR';
  return paidKurus < totalKurus ? 'KISMI' : 'TAMAM';
}

export interface ExamAccount {
  /** null: muayeneye bağlı olmayan eski kayıtlar (devir bakiyesi, bağlanamayan plan/ödeme). */
  examinationId: string | null;
  at: string | null;
  doctor: Named | null;
  complaint: string | null;
  current: boolean;
  /** Bağlı onaylı tedavilerin tutarı (+ muayenesiz grupta devir bakiyesi). */
  totalKurus: number;
  /** Tedavilere dağıtılmış ödemeler (iade eksi). */
  paidKurus: number;
  /** Tedavi borcu; eksi değer tedaviye fazla ödemedir. */
  remainingKurus: number;
  /** Bu muayenede alınıp henüz bir tedaviye mahsup edilmemiş tutar. */
  advanceKurus: number;
  lateKurus: number;
  status: ExamPayStatus;
  planIds: string[];
}

export interface ExamAccountsInput {
  /** Hastanın muayeneleri (sıra önemsiz; en yenisi mevcut muayenedir). */
  exams: { id: string; at: string; doctor: Named; complaint: string }[];
  /** Onaylı planlar: muayenesi, tutarı, tahsisli ödemesi ve gecikmiş taksiti. */
  plans: { id: string; examinationId: string | null; totalKurus: number; paidKurus: number; lateKurus: number }[];
  /** Ödemelerin tedaviye dağıtılmamış kısmı (iptal edilmişse 0, iadede eksi). */
  payments: { examinationId: string | null; unallocatedKurus: number }[];
  openingKurus: number;
}

export interface ExamAccountsResult {
  exams: ExamAccount[];
  currentExamId: string | null;
  /** Mevcut muayene dışındaki gruplarda kalan borç toplamı (fazla ödeme mahsup edilmez). */
  previousDebtKurus: number;
  /** Tüm muayenelerde mahsup bekleyen avans. */
  advanceKurus: number;
}

/** Bir ödemenin net etkisi ve tedaviye dağıtılmamış kısmı (iptal: 0). */
export function paymentNet(x: { amountKurus: number; refund: boolean; cancelledAt: string | null }, allocatedKurus: number): { net: number; unallocated: number } {
  if (x.cancelledAt) return { net: 0, unallocated: 0 };
  const sign = x.refund ? -1 : 1;
  return { net: sign * x.amountKurus, unallocated: sign * (x.amountKurus - allocatedKurus) };
}

/** Dağıtım doğrulaması: toplam ödeme tutarını aşamaz, plan tekrar edemez, tutarlar pozitif. */
export function allocationError(amountKurus: number, alreadyKurus: number, rows: { planId: string; amountKurus: number }[]): string | null {
  if (rows.some((r) => !(r.amountKurus > 0))) return 'Dağıtılan tutarlar sıfırdan büyük olmalı.';
  if (new Set(rows.map((r) => r.planId)).size !== rows.length) return 'Aynı tedavi birden fazla satırda seçilemez.';
  if (alreadyKurus + rows.reduce((n, r) => n + r.amountKurus, 0) > amountKurus) return 'Dağıtılan toplam, ödeme tutarını aşamaz.';
  return null;
}

export function buildExamAccounts({ exams, plans, payments, openingKurus }: ExamAccountsInput): ExamAccountsResult {
  const sorted = [...exams].sort((a, b) => b.at.localeCompare(a.at));
  const known = new Set(sorted.map((e) => e.id));
  const key = (id: string | null) => (id && known.has(id) ? id : null);
  type Acc = { total: number; paid: number; adv: number; late: number; plans: string[]; any: boolean };
  const acc = new Map<string | null, Acc>();
  const get = (k: string | null) => acc.get(k) ?? acc.set(k, { total: 0, paid: 0, adv: 0, late: 0, plans: [], any: false }).get(k)!;
  get(null).total = openingKurus;
  for (const p of plans) {
    const a = get(key(p.examinationId));
    a.total += p.totalKurus; a.paid += p.paidKurus; a.late += p.lateKurus; a.plans.push(p.id); a.any = true;
  }
  for (const x of payments) { const a = get(key(x.examinationId)); a.adv += x.unallocatedKurus; a.any = true; }
  const currentExamId = sorted[0]?.id ?? null;
  const row = (id: string | null, e: ExamAccountsInput['exams'][number] | null): ExamAccount => {
    const a = get(id);
    return {
      examinationId: id, at: e?.at ?? null, doctor: e?.doctor ?? null, complaint: e?.complaint ?? null, current: id === currentExamId,
      totalKurus: a.total, paidKurus: a.paid, remainingKurus: a.total - a.paid, advanceKurus: a.adv, lateKurus: a.late,
      status: examPayStatus(a.total, a.paid), planIds: a.plans,
    };
  };
  const out = sorted.map((e) => row(e.id, e));
  const loose = get(null);
  if (!sorted.length || loose.total !== 0 || loose.any) out.push(row(null, null));
  return {
    exams: out, currentExamId,
    previousDebtKurus: out.filter((a) => !a.current && a.remainingKurus > 0).reduce((n, a) => n + a.remainingKurus, 0),
    advanceKurus: out.reduce((n, a) => n + a.advanceKurus, 0),
  };
}
