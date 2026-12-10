import { describe, expect, it } from 'vitest';
import { addMonths, daysUntil, dueState, isLowStock, normCode, suggestedOrder } from './stock';

describe('stok yardımcıları', () => {
  it('minimum seviye ve sipariş önerisi', () => {
    expect(isLowStock(3, 3)).toBe(true);
    expect(isLowStock(4, 3)).toBe(false);
    expect(isLowStock(0, 0)).toBe(false);
    expect(suggestedOrder(1, 5)).toBe(9);
    expect(suggestedOrder(20, 5)).toBe(1);
  });
  it('SKT ve cihaz tarihi durumu', () => {
    expect(daysUntil('2026-12-10', '2026-12-08')).toBe(2);
    expect(dueState('2026-12-07', '2026-12-08', 14)).toBe('GECTI');
    expect(dueState('2026-12-20', '2026-12-08', 14)).toBe('YAKIN');
    expect(dueState('2027-06-01', '2026-12-08', 14)).toBe('OK');
    expect(dueState(null, '2026-12-08', 14)).toBeNull();
  });
  it('ay ekleme ay sonunu taşırmaz', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-08', 12)).toBe('2027-12-08');
  });
  it('barkod normalleştirme', () => {
    expect(normCode(' ab 12 ')).toBe('AB12');
    expect(normCode(null)).toBe('');
  });
});
