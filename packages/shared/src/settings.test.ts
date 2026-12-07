import { describe, expect, it } from 'vitest';
import { accessActionLabel, parseTime, parseTlToKurus, parseTrDate, renderMessage, unknownMessageVars } from './api';

describe('ayar yardımcıları (DENT-12)', () => {
  it('TL tutarını kuruşa çevirir', () => {
    expect(parseTlToKurus('1.250,50')).toBe(125050);
    expect(parseTlToKurus('₺ 1.250')).toBe(125000);
    expect(parseTlToKurus('1250.5')).toBe(125050);
    expect(parseTlToKurus('-300')).toBe(-30000);
    expect(parseTlToKurus('abc')).toBeNull();
  });
  it('tarih ve saat okur', () => {
    expect(parseTrDate('05.03.1990')).toBe('1990-03-05');
    expect(parseTrDate('2024-12-31')).toBe('2024-12-31');
    expect(parseTrDate('31/02/2024')).toBeNull();
    expect(parseTime('9:30')).toBe('09:30');
    expect(parseTime('0930')).toBe('09:30');
    expect(parseTime('25:00')).toBeNull();
  });
  it('mesaj değişkenlerini doldurur ve tanımsızları bulur', () => {
    expect(renderMessage('Sayın {hasta}, {saat}', { hasta: 'Ayşe' })).toBe('Sayın Ayşe, {saat}');
    expect(unknownMessageVars('{hasta} {isim}')).toEqual(['isim']);
    expect(accessActionLabel('hasta:goruntule')).toBe('Hasta · görüntüle');
  });
});
