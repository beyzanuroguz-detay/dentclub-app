import type { AppointmentView } from '@dentclub/shared';
import { describe, expect, it } from 'vitest';
import { dative, dativeTime, findConflict } from './moveRules';

const appt = (id: string, doctorId: string, unitId: string | null, from: string, to: string, status = 'PLANLANDI') =>
  ({ id, doctor: { id: doctorId }, unit: unitId ? { id: unitId } : null, status, startsAt: `2027-01-04T${from}:00+03:00`, endsAt: `2027-01-04T${to}:00+03:00` }) as AppointmentView;
const slot = (time: string, extra = {}) => ({ doctorId: 'd1', unitId: 'u1', startsAt: `2027-01-04T${time}:00+03:00`, durationMin: 30, ...extra });

describe('taşıma kuralları', () => {
  const list = [appt('a', 'd1', 'u2', '10:00', '10:30'), appt('b', 'd2', 'u1', '11:00', '11:30'), appt('c', 'd1', 'u1', '12:00', '12:30', 'IPTAL')];

  it('aynı hekim ya da aynı ünit doluysa çakışma', () => {
    expect(findConflict(list, slot('10:15'))).toContain('Hekim');
    expect(findConflict(list, slot('11:15'))).toContain('Ünit');
    expect(findConflict(list, slot('11:15', { unitId: null }))).toBeNull();
  });

  it('bitişik saat, iptal kaydı ve randevunun kendisi çakışma sayılmaz', () => {
    expect(findConflict(list, slot('10:30'))).toBeNull();
    expect(findConflict(list, slot('12:00'))).toBeNull();
    expect(findConflict(list, slot('10:15', { id: 'a' }))).toBeNull();
  });

  it('ada ve saate yönelme eki', () => {
    expect(dative('Dt. Nazlı Alpdoğan')).toBe("Dt. Nazlı Alpdoğan'a");
    expect(dative('Dt. Bersu Leylek')).toBe("Dt. Bersu Leylek'e");
    expect(dative('Dt. Gece')).toBe("Dt. Gece'ye");
    expect(['10:30', '09:15', '12:00', '16:00', '10:45', '20:00'].map(dativeTime)).toEqual(["10:30'a", "09:15'e", "12:00'ye", "16:00'ya", "10:45'e", "20:00'ye"]);
  });
});
