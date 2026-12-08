import { describe, expect, it } from 'vitest';
import { percent, reportRangeError } from './api';

describe('rapor aralığı', () => {
  it('geçerli, ters ve uzun aralık', () => {
    expect(reportRangeError('2026-12-01', '2026-12-08')).toBeNull();
    expect(reportRangeError('2026-12-08', '2026-12-01')).toMatch(/sonra/);
    expect(reportRangeError('2025-01-01', '2026-12-01')).toMatch(/366/);
    expect(reportRangeError('2026-13', '2026-12-01')).toMatch(/YYYY/);
  });
  it('yüzde', () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(0, 0)).toBeNull();
  });
});
