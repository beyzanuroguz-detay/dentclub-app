import { describe, expect, it } from 'vitest';
import { computeEarning, monthRange } from './earnings';

describe('hakediş', () => {
  it('net kârdan %40 hekim, %20 şirket; gece hekimine prim', () => {
    expect(computeEarning(1_000_000, 100_000, 400_000, 'HEKIM')).toEqual({ netKurus: 500_000, doctorKurus: 200_000, bonusKurus: 0, companyKurus: 100_000 });
    expect(computeEarning(1_000_000, 0, 0, 'GECE_HEKIMI').bonusKurus).toBe(100_000);
  });
  it('zarar varsa pay sıfır', () => {
    expect(computeEarning(100, 0, 500, 'HEKIM')).toMatchObject({ netKurus: -400, doctorKurus: 0, companyKurus: 0 });
  });
  it('ay aralığı', () => {
    expect(monthRange('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });
});
