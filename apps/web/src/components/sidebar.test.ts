import { describe, expect, it } from 'vitest';
import { initialOpen } from './sidebar';

describe('sol menü varsayılanı', () => {
  it('seçim yoksa masaüstünde açık, tablet ve mobilde kapalı', () => {
    expect(initialOpen(null, false)).toBe(true);
    expect(initialOpen(null, true)).toBe(false);
  });
  it('kayıtlı seçim ekran boyutundan önce gelir', () => {
    expect(initialOpen('open', true)).toBe(true);
    expect(initialOpen('closed', false)).toBe(false);
  });
});
