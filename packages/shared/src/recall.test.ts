import { describe, expect, it } from 'vitest';
import { adIssues, addMonthsIso, isBirthday, visitBucket } from './recall';

describe('hatırlatma kuralları (DENT-17)', () => {
  it('reklam yasağına aykırı ifadeleri yakalar', () => {
    expect(adIssues('Doğum gününüze özel %20 indirim!')).toHaveLength(2);
    expect(adIssues('Google yorumlarınızı bekleriz')).toEqual(['Yorum/puan isteği olamaz']);
    expect(adIssues('Doğum gününüzü kutlarız {hasta}, size küçük bir hediyemiz var; kliniğimize bekleriz.')).toEqual([]);
  });
  it('ay ekler, ay sonunu taşırmaz', () => {
    expect(addMonthsIso('2026-08-31', -6)).toBe('2026-02-28');
    expect(addMonthsIso('2026-12-07', 1)).toBe('2027-01-07');
  });
  it('doğum günü; 29 Şubat artık olmayan yılda 28 Şubat', () => {
    expect(isBirthday('1990-12-07', '2026-12-07')).toBe(true);
    expect(isBirthday('1992-02-29', '2027-02-28')).toBe(true);
    expect(isBirthday('1992-02-29', '2028-02-28')).toBe(false);
    expect(isBirthday(null, '2026-12-07')).toBe(false);
  });
  it('son gelişe göre kontrol / uzun süre', () => {
    expect(visitBucket('2026-06-07', '2026-12-07')).toBe('KONTROL_HATIRLATMA');
    expect(visitBucket('2026-06-08', '2026-12-07')).toBeNull();
    expect(visitBucket('2025-12-07', '2026-12-07')).toBe('UZUN_SURE');
    expect(visitBucket(null, '2026-12-07')).toBeNull();
  });
});
