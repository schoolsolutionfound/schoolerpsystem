/**
 * @file payrollUtils.ts
 * @description Shared payroll display helpers and picker options.
 */

import { PayrollFrequency } from '../types/finance';

export const capitalize = (s: string) => (s ? (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, ' ') : s);

export const WEEKDAYS: { value: number; label: string }[] = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
];

export const FREQUENCY_OPTIONS: { value: PayrollFrequency; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'days_of_month', label: 'Specific days of month' },
  { value: 'daily', label: 'Daily' },
];

export interface PayrollFrequencyDisplay {
  frequency: PayrollFrequency;
  dayOfMonth?: number | null;
  daysOfMonth?: number[] | null;
  weekday?: number | null;
}

export function payrollFrequencyLabel(s: PayrollFrequencyDisplay): string {
  if (s.frequency === 'monthly') return `Monthly · ${s.dayOfMonth || 1}`;
  if (s.frequency === 'weekly') {
    const wd = WEEKDAYS.find((w) => w.value === s.weekday);
    return `Weekly · ${wd ? wd.label : '—'}`;
  }
  if (s.frequency === 'days_of_month') {
    const days = Array.isArray(s.daysOfMonth) && s.daysOfMonth.length ? s.daysOfMonth.join(', ') : '1';
    return `On day ${days}`;
  }
  return 'Daily';
}

/** Status of one salary in a person's payroll history. */
export function payrollRowStatus(row: { status: string; amount: number; paidAmount?: number; advanceUsed?: number; payrollType?: string }): { label: string; color: string } {
  if (row.payrollType === 'advance') return { label: 'Extra paid', color: '#1D4ED8' };
  if (row.status === 'paid') return { label: 'Paid', color: '#15803D' };
  if (row.status === 'overdue') return { label: 'Overdue', color: '#B91C1C' };
  const paid = (row.paidAmount || 0) + (row.advanceUsed || 0);
  return { label: paid > 0 && paid < row.amount ? 'Part paid' : 'To pay', color: '#B45309' };
}
