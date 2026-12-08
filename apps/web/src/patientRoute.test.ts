import { describe, expect, it } from 'vitest';
import { parseLegacyLink, parsePatient, patientSearch } from './patientRoute';

describe('hasta çekmecesi adresi', () => {
  it('?hasta ve sekme okunur', () => {
    expect(parsePatient('?hasta=h1&sekme=plan')).toEqual({ id: 'h1', tab: 'plan' });
    expect(parsePatient('')).toBeNull();
  });
  it('yazarken diğer parametreler korunur, kapatınca temizlenir', () => {
    expect(patientSearch('?a=1', { id: 'h1' })).toBe('?a=1&hasta=h1');
    expect(patientSearch('?hasta=h1&sekme=plan', null)).toBe('');
  });
  it('eski bildirim linkleri çekmeceye çevrilir', () => {
    expect(parseLegacyLink('hastalar/h0/seans')).toEqual({ id: 'h0', tab: 'seans' });
    expect(parseLegacyLink('#hastalar/h6')).toEqual({ id: 'h6', tab: null });
    expect(parseLegacyLink('lab')).toBeNull();
    expect(parseLegacyLink('hastalar')).toBeNull();
  });
});
