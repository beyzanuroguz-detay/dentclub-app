/** DENT-24: sadakat programı (puan, seviye, kişiye özel teklif). */

export const LOYALTY = {
  /** Her 100 TL net tahsilat = 1 puan */
  kurusPerPoint: 10_000,
  /** 1 puan = 1 TL indirim */
  pointValueKurus: 100,
} as const;

export const LOYALTY_TIERS = [
  { id: 'BRONZ', label: 'Bronz', min: 0 },
  { id: 'GUMUS', label: 'Gümüş', min: 250 },
  { id: 'ALTIN', label: 'Altın', min: 1000 },
] as const;
export type LoyaltyTier = (typeof LOYALTY_TIERS)[number]['id'];

export const OFFER_STATUSES = { ACIK: 'Açık', KULLANILDI: 'Kullanıldı', IPTAL: 'İptal' } as const;
export type OfferStatus = keyof typeof OFFER_STATUSES;

export const pointsFromKurus = (netKurus: number) => Math.max(0, Math.floor(netKurus / LOYALTY.kurusPerPoint));

/** Seviye, toplam kazanılan puana göre (harcanan puan seviyeyi düşürmez). */
export function loyaltyTier(earned: number): { tier: LoyaltyTier; next: { tier: LoyaltyTier; remaining: number } | null } {
  let i = 0;
  LOYALTY_TIERS.forEach((t, k) => { if (earned >= t.min) i = k; });
  const n = LOYALTY_TIERS[i + 1];
  return { tier: LOYALTY_TIERS[i].id, next: n ? { tier: n.id, remaining: n.min - earned } : null };
}

export interface OfferSuggestion { title: string; discountPct: number | null; discountKurus: number | null; points: number | null; reason: string }

/** Kişiye özel teklif önerileri; hekim/asistan uygun olanı teklif olarak kaydeder. */
export function offerSuggestions(x: { tier: LoyaltyTier; balance: number; birthdayMonth: boolean; monthsSinceVisit: number | null }): OfferSuggestion[] {
  const out: OfferSuggestion[] = [];
  if (x.birthdayMonth) out.push({ title: 'Doğum günü: diş taşı temizliğinde %20 indirim', discountPct: 20, discountKurus: null, points: null, reason: 'Doğum ayı' });
  if (x.monthsSinceVisit != null && x.monthsSinceVisit >= 6) out.push({ title: 'Kontrol muayenesine dönüş: %15 indirim', discountPct: 15, discountKurus: null, points: null, reason: `${x.monthsSinceVisit} aydır gelmedi` });
  if (x.tier === 'ALTIN') out.push({ title: 'Altın üye: beyazlatmada %10 indirim', discountPct: 10, discountKurus: null, points: null, reason: 'Altın seviye' });
  else if (x.tier === 'GUMUS') out.push({ title: 'Gümüş üye: yıllık kontrolde %5 indirim', discountPct: 5, discountKurus: null, points: null, reason: 'Gümüş seviye' });
  if (x.balance >= 100) {
    const pts = Math.floor(x.balance / 100) * 100;
    out.push({ title: `${pts} puanı kullan: ${(pts * LOYALTY.pointValueKurus) / 100} TL indirim`, discountPct: null, discountKurus: pts * LOYALTY.pointValueKurus, points: pts, reason: `${x.balance} puan birikti` });
  }
  return out;
}

export interface LoyaltyMoveView { id: string; at: string; points: number; reason: string; by: string }
export interface LoyaltyOfferView {
  id: string;
  title: string;
  discountPct: number | null;
  discountKurus: number | null;
  points: number | null;
  validUntil: string;
  status: OfferStatus;
  expired: boolean;
  note: string | null;
  by: string;
  at: string;
  closedAt: string | null;
}
export interface LoyaltyView {
  patientId: string;
  earnedFromPayments: number;
  /** Elle eklenen (+) ve harcanan (−) puanların toplamı */
  manual: number;
  balance: number;
  tier: LoyaltyTier;
  next: { tier: LoyaltyTier; remaining: number } | null;
  moves: LoyaltyMoveView[];
  offers: LoyaltyOfferView[];
  suggestions: OfferSuggestion[];
}
export interface LoyaltyMoveInput { points: number; reason: string }
export interface LoyaltyOfferInput { title: string; discountPct?: number | null; discountKurus?: number | null; points?: number | null; validUntil: string; note?: string | null }
