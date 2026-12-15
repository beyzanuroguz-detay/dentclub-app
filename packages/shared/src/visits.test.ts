import { describe, expect, it } from 'vitest';
import { allocationError, buildExamAccounts, examPayStatus } from './visits';

const doc = { id: 'd', name: 'Dt' };
const exams = [{ id: 'e1', at: '2026-11-01T09:00:00Z', doctor: doc, complaint: 'a' }, { id: 'e2', at: '2026-12-10T09:00:00Z', doctor: doc, complaint: 'b' }];

describe('muayene bazlı ödeme durumu (DENT-64)', () => {
  it('durumlar', () => {
    expect(examPayStatus(0, 500)).toBe('UCRET_YOK');
    expect(examPayStatus(1000, 0)).toBe('BEKLENIYOR');
    expect(examPayStatus(1000, 400)).toBe('KISMI');
    expect(examPayStatus(1000, 1000)).toBe('TAMAM');
  });
  it('yeni muayene devralmaz; önceki borç ve avans ayrı', () => {
    const r = buildExamAccounts({
      exams, openingKurus: 200,
      plans: [{ id: 'p1', examinationId: 'e1', totalKurus: 1000, paidKurus: 400, lateKurus: 100 }],
      payments: [{ examinationId: 'e2', unallocatedKurus: 300 }],
    });
    expect(r.currentExamId).toBe('e2');
    expect(r.exams[0]).toMatchObject({ examinationId: 'e2', current: true, status: 'UCRET_YOK', advanceKurus: 300 });
    expect(r.exams[1]).toMatchObject({ examinationId: 'e1', status: 'KISMI', remainingKurus: 600, lateKurus: 100 });
    expect(r.exams[2]).toMatchObject({ examinationId: null, remainingKurus: 200 });
    expect(r.previousDebtKurus).toBe(800);
    expect(r.advanceKurus).toBe(300);
  });
  it('muayenesi olmayan hastada eski kayıtlar mevcut sayılır', () => {
    const r = buildExamAccounts({ exams: [], openingKurus: 0, plans: [{ id: 'p', examinationId: null, totalKurus: 500, paidKurus: 500, lateKurus: 0 }], payments: [] });
    expect(r.exams).toHaveLength(1);
    expect(r.exams[0]).toMatchObject({ current: true, status: 'TAMAM' });
  });
  it('dağıtım doğrulaması', () => {
    expect(allocationError(1000, 0, [{ planId: 'a', amountKurus: 600 }, { planId: 'b', amountKurus: 400 }])).toBeNull();
    expect(allocationError(1000, 0, [{ planId: 'a', amountKurus: 1200 }])).toMatch(/aşamaz/);
    expect(allocationError(1000, 0, [{ planId: 'a', amountKurus: 1 }, { planId: 'a', amountKurus: 1 }])).toMatch(/birden fazla/);
  });
});
