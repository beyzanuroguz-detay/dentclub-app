import { describe, expect, it } from 'vitest';
import { loyaltyTier, offerSuggestions, perioSummary, pointsFromKurus, validatePerio } from './index';

describe('periodontal', () => {
  const s = (pd: number, rec = 0, bop = false) => ({ pd, rec, bop, plaque: false, sup: false });
  it('özet: ortalama, BOP, ≥4/≥6, KAK evresi', () => {
    const r = perioSummary({
      '16': { missing: false, mobility: 1, furcation: 2, sites: { MB: s(6, 1, true), B: s(3), DB: s(2) } },
      '18': { missing: true, mobility: null, furcation: null, sites: {} },
    });
    expect(r).toMatchObject({ measuredSites: 3, meanPd: 3.7, bopPct: 33, sites4: 1, sites6: 1, maxCal: 7, missing: 1, stage: 'EVRE_3' });
  });
  it('doğrulama', () => {
    expect(validatePerio({})).toHaveLength(1);
    const f = validatePerio({ '19': { missing: false, mobility: null, furcation: null, sites: {} }, '11': { missing: false, mobility: 4, furcation: null, sites: { B: s(20) } } });
    expect(f.map((x) => x.field)).toEqual(['teeth.11.mobility', 'teeth.11.B.pd', 'teeth.19']);
  });
});

describe('sadakat', () => {
  it('puan ve seviye', () => {
    expect(pointsFromKurus(2_599_000)).toBe(259);
    expect(loyaltyTier(259)).toEqual({ tier: 'GUMUS', next: { tier: 'ALTIN', remaining: 741 } });
    expect(loyaltyTier(1000).next).toBeNull();
  });
  it('kişiye özel öneriler', () => {
    const o = offerSuggestions({ tier: 'ALTIN', balance: 250, birthdayMonth: true, monthsSinceVisit: 7 });
    expect(o.map((x) => x.reason)).toEqual(['Doğum ayı', '7 aydır gelmedi', 'Altın seviye', '250 puan birikti']);
    expect(o[3].discountKurus).toBe(20_000);
  });
});
