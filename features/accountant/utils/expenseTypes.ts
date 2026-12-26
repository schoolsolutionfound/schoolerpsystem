import type { IconName } from '../../shared/components/fees/moneyUi';
import type { ListOptionRow } from '../../../api/accounts';
import type { ExpenseCategory, ExpenseRecord } from '../types/finance';

export type ExpenseType = 'salary' | 'bus' | 'utility' | 'maintenance' | 'hostel' | 'other' | `opt_${string}`;

interface ExpenseTypeOption {
  key: ExpenseType;
  label: string;
  icon: IconName;
  categories: ExpenseCategory[];
  /** Offered when adding an expense. */
  active?: boolean;
}

/** How expenses are grouped on screen. Every saved category belongs to one type. */
export const EXPENSE_TYPES: ExpenseTypeOption[] = [
  { key: 'salary', label: 'Salaries', icon: 'account-cash-outline', categories: ['salary'] },
  { key: 'bus', label: 'Bus', icon: 'bus', categories: ['bus_fuel', 'bus_maintenance', 'bus_expense'] },
  { key: 'utility', label: 'Utilities', icon: 'lightning-bolt-outline', categories: ['utility'] },
  { key: 'maintenance', label: 'Maintenance', icon: 'tools', categories: ['maintenance'] },
  { key: 'hostel', label: 'Hostel', icon: 'bed-outline', categories: ['hostel_expense'] },
  { key: 'other', label: 'Other', icon: 'dots-horizontal-circle-outline', categories: ['other'] },
];

/** The built-in types plus the school's own, with "Other" last. */
export function withOwnTypes(own: ListOptionRow[]): ExpenseTypeOption[] {
  const custom = own.map((c) => {
    const key = c.key as `opt_${string}`;
    return { key, label: c.label, icon: 'tag-outline' as const, categories: [key], active: c.active };
  });
  return [...EXPENSE_TYPES.slice(0, -1), ...custom, EXPENSE_TYPES[EXPENSE_TYPES.length - 1]];
}

export const expenseDate = (r: ExpenseRecord): string => r.paymentDate || r.dueDate || '';
