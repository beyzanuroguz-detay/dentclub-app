import { describe, expect, it } from 'vitest';
import { addMonths, freeSlots, inShift, lanes, monthGrid, offShift, weekDays } from './calendarLayout';
import { at, weekday } from '../format';

describe('takvim yerleşimi', () => {
  it('hafta pazartesiden başlar', () => {
    expect(weekDays('2026-12-07')[0]).toBe('2026-12-07');
    expect(weekDays('2026-12-13')[0]).toBe('2026-12-07');
    expect(weekDays('2026-12-13')[6]).toBe('2026-12-13');
  });
  it('vardiya dışı aralıklar', () => {
    expect(offShift([{ startsAt: '09:00', endsAt: '18:00' }], 480, 1200)).toEqual([[480, 540], [1080, 1200]]);
  });
  it('çakışanlar ayrı şeride, çakışmayanlar tam genişliğe', () => {
    const a = (startsAt: string, endsAt: string) => ({ startsAt, endsAt });
    const r = lanes([a('09:00', '10:00'), a('09:30', '10:30'), a('11:00', '12:00')]);
    expect(r.map((x) => [x.lane, x.of])).toEqual([[0, 2], [1, 2], [0, 1]]);
  });
  it('ay ızgarası tam haftalardan oluşur', () => {
    const g = monthGrid('2026-12-07');
    expect([g[0], g[g.length - 1], g.length]).toEqual(['2026-11-30', '2027-01-03', 35]);
    expect(monthGrid('2027-02-10').length).toBe(28);
  });
  it('ay atlarken gün taşmaz', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
  });
  it('mesai kontrolü: aralığa sığmalı, 00:00 bitiş gün sonudur', () => {
    const shifts = [{ weekday: 1, startsAt: '18:00', endsAt: '00:00' }];
    expect(inShift(shifts, '2026-12-07', '23:00', 60)).toBe(true);
    expect(inShift(shifts, '2026-12-07', '17:45', 30)).toBe(false);
    expect(inShift(shifts, '2026-12-08', '19:00', 30)).toBe(false);
  });
});

describe('freeSlots', () => {
  it('vardiya içinde dolu randevuyla çakışmayan saatleri verir', () => {
    const shifts = [{ weekday: weekday('2030-01-07'), startsAt: '09:00', endsAt: '11:00' }];
    const busy = [{ startsAt: at('2030-01-07', '09:30'), endsAt: at('2030-01-07', '10:00') }];
    expect(freeSlots(shifts, '2030-01-07', 30, busy, 0)).toEqual(['09:00', '10:00', '10:15', '10:30']);
  });
});
