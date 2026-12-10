// ── Kasa kapanışı ve hekim hakedişi (DENT-22) ──────────────────────────
import type { PaymentMethod } from './api';

/**
 * Hakediş kuralı: net kâr = tahsilat − iade − lab maliyeti.
 * Hekim %40, şirket %20 (kalan %40 klinik giderleri). Gece hekimine ayrıca gece primi.
 */
export const EARNING_RULES = {
  HEKIM: { doctorPct: 40, companyPct: 20, bonusPct: 0 },
  YONETICI: { doctorPct: 40, companyPct: 20, bonusPct: 0 },
  GECE_HEKIMI: { doctorPct: 40, companyPct: 20, bonusPct: 10 },
} as const;
export type EarningRole = keyof typeof EARNING_RULES;

export interface EarningCalc { netKurus: number; doctorKurus: number; bonusKurus: number; companyKurus: number }

export function computeEarning(collectedKurus: number, refundKurus: number, labKurus: number, role: EarningRole): EarningCalc {
  const r = EARNING_RULES[role];
  const netKurus = collectedKurus - refundKurus - labKurus;
  const base = Math.max(0, netKurus);
  const pct = (p: number) => Math.round((base * p) / 100);
  return { netKurus, doctorKurus: pct(r.doctorPct), bonusKurus: pct(r.bonusPct), companyKurus: pct(r.companyPct) };
}

/** 'YYYY-MM' ayının ilk ve son günü. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export interface EarningRow extends EarningCalc {
  doctor: { id: string; name: string; role: EarningRole };
  collectedKurus: number;
  refundKurus: number;
  labKurus: number;
}
export interface EarningsView {
  month: string;
  locked: { at: string; by: string } | null;
  rows: EarningRow[];
  /** Plana bağlı olmayan tahsilat (hakedişe girmez; yalnız yöneticiye görünür). */
  unassignedKurus: number | null;
}

export interface CashClosing {
  day: string;
  totals: Partial<Record<PaymentMethod, number>>;
  expectedCashKurus: number;
  countedKurus: number;
  diffKurus: number;
  note: string | null;
  by: string;
  at: string;
}
export interface CashCloseInput { day: string; countedKurus: number; note?: string | null }
