import type { IconName } from '../../shared/components/fees/moneyUi';
import type { ExpenseCategory, ExpenseRecord } from '../types/finance';

export type ExpenseType = 'salary' | 'bus' | 'utility' | 'maintenance' | 'hostel' | 'other';

/** How expenses are grouped on screen. Every saved category belongs to one type. */
export const EXPENSE_TYPES: { key: ExpenseType; label: string; icon: IconName; categories: ExpenseCategory[] }[] = [
  { key: 'salary', label: 'Salaries', icon: 'account-cash-outline', categories: ['salary'] },
  { key: 'bus', label: 'Bus', icon: 'bus', categories: ['bus_fuel', 'bus_maintenance', 'bus_expense'] },
  { key: 'utility', label: 'Utilities', icon: 'lightning-bolt-outline', categories: ['utility'] },
  { key: 'maintenance', label: 'Maintenance', icon: 'tools', categories: ['maintenance'] },
  { key: 'hostel', label: 'Hostel', icon: 'bed-outline', categories: ['hostel_expense'] },
  { key: 'other', label: 'Other', icon: 'dots-horizontal-circle-outline', categories: ['other'] },
];

export const expenseDate = (r: ExpenseRecord): string => r.paymentDate || r.dueDate || '';
