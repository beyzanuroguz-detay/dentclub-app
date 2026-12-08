import { describe, expect, it } from 'vitest';
import { LAB_TRANSITIONS, labFittingWindow, labLateDays } from './api';

describe('laboratuvar kuralları (DENT-15)', () => {
  it('prova teslimden 4–5 gün sonra önerilir', () => {
    expect(labFittingWindow('2026-12-28')).toEqual({ from: '2027-01-01', to: '2027-01-02' });
  });
  it('gecikme yalnız laboratuvardaki işte sayılır', () => {
    expect(labLateDays({ status: 'LABDA', dueDate: '2026-12-01' }, '2026-12-04')).toBe(3);
    expect(labLateDays({ status: 'LABDA', dueDate: '2026-12-04' }, '2026-12-04')).toBe(0);
    expect(labLateDays({ status: 'GELDI', dueDate: '2026-12-01' }, '2026-12-04')).toBe(0);
  });
  it('biten iş yeniden açılmaz, prova sonrası laba geri dönebilir', () => {
    expect(LAB_TRANSITIONS.TAKILDI).toEqual([]);
    expect(LAB_TRANSITIONS.PROVA).toContain('LABDA');
  });
});
