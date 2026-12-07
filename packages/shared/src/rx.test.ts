import { describe, expect, it } from 'vitest';
import { drugOf, EMPTY_ANAMNESIS, rxBoxes, rxConflicts } from './api';

describe('reçete çakışma (DENT-14)', () => {
  it('ilacı marka ya da etken maddeden tanır', () => {
    expect(drugOf('Amoklavin 1gr tb')?.cls).toBe('PENISILIN');
    expect(drugOf('naproksen 550')?.cls).toBe('NSAII');
    expect(drugOf('Vitamin C')).toBeUndefined();
  });
  it('penisilin alerjisi, kan sulandırıcı ve serbest alerji notu uyarır', () => {
    const a = { ...EMPTY_ANAMNESIS, allergies: ['PENISILIN' as const], medFlags: ['KAN_SULANDIRICI' as const], allergiesOther: 'Klorheksidin' };
    const c = rxConflicts([{ name: 'Amoklavin 1 gr tb.' }, { name: 'Apranax Forte 550 mg tb.' }, { name: 'Klorhex gargara' }, { name: 'Parol 500 mg tb.' }], a);
    expect(c.map((x) => `${x.kind}:${x.item.split(' ')[0]}`)).toEqual(['ALERJI:Amoklavin', 'ETKILESIM:Apranax', 'ALERJI:Klorhex']);
    expect(rxConflicts([{ name: 'Amoklavin' }], EMPTY_ANAMNESIS)).toEqual([]);
    expect(rxConflicts([{ name: 'Amoklavin' }], null)).toEqual([]);
  });
  it('kutu yazımı', () => expect(rxBoxes(1)).toBe('I (Bir) B'));
});
