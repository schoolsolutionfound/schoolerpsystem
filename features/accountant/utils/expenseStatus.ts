import type { Tone } from '../../shared/components/fees/moneyUi';
import type { ExpenseRecord } from '../types/finance';

export function expenseStatus(r: ExpenseRecord): { text: string; tone: Tone } {
  if (r.payrollType === 'advance') return { text: 'Extra paid', tone: 'blue' };
  if (r.status === 'paid') return { text: 'Paid', tone: 'green' };
  if (r.status === 'overdue') return { text: 'Overdue', tone: 'red' };
  return { text: r.paidAmount || r.advanceUsed ? 'Part paid' : 'To pay', tone: 'orange' };
}
