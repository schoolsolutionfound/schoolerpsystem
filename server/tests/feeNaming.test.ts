import { describe, expect, it } from 'vitest';
import { academicYearOf, feeTitle, paymentLabels } from '../../features/shared/components/fees/feeNaming';

describe('academicYearOf', () => {
  it('runs from April to March', () => {
    expect(academicYearOf(new Date(2026, 11, 25))).toBe('2026-27');
    expect(academicYearOf(new Date(2027, 2, 31))).toBe('2026-27');
    expect(academicYearOf(new Date(2027, 3, 1))).toBe('2027-28');
    expect(academicYearOf(new Date(2099, 5, 1))).toBe('2099-00');
    expect(academicYearOf(new Date(2026, 11, 25), -1)).toBe('2025-26');
  });
});

describe('feeTitle', () => {
  const fee = { category: 'student_fee', customName: '', term: '', academicYear: '2026-27' };
  it('names a fee from its type, term and year', () => {
    expect(feeTitle(fee)).toBe('School fees 2026-27');
    expect(feeTitle({ ...fee, category: 'uniform_fee', term: 'Term 1' })).toBe('Uniform Term 1 2026-27');
    expect(feeTitle({ ...fee, academicYear: '' })).toBe('School fees');
  });
  it('uses the typed name for "Other", without repeating the year', () => {
    expect(feeTitle({ ...fee, category: 'misc', customName: 'School trip' })).toBe('School trip 2026-27');
    expect(feeTitle({ ...fee, category: 'misc', customName: 'Trip 2026-27' })).toBe('Trip 2026-27');
    expect(feeTitle({ ...fee, category: 'misc', customName: ' ' })).toBe('');
  });
});

describe('paymentLabels', () => {
  it('always offers enough installments', () => {
    expect(paymentLabels(1)).toContain('Installment 4');
    expect(paymentLabels(6)).toContain('Installment 6');
    expect(paymentLabels(1).slice(0, 2)).toEqual(['Full payment', 'Partial payment']);
  });
});
