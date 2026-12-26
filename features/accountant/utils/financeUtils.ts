/**
 * @file financeUtils.ts
 * @description Shared utility functions for the Finance & Accounting module.
 */

import { findExpenseCategory } from './expenseCategories';
import { findIncomeCategory } from './incomeCategories';
import { findFeeCategory } from '../../shared/components/fees/feeCategories';

/** Formats a numeric amount as an Indian-Rupee string. */
export const formatINR = (amount: number): string =>
  '₹' + Math.abs(amount).toLocaleString('en-IN');

/** Converts an arbitrary category key into a readable label. */
const humanizeCategory = (cat: string): string =>
  cat
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** Returns human-readable label for an income category */
export const getIncomeCategoryLabel = (cat: string): string => {
  if (cat === 'other_fee') return 'Other fees';
  if (cat === 'fee_advance') return 'Paid in advance';
  if (cat?.startsWith('opt_')) return findIncomeCategory(cat)?.label ?? 'Other Income';
  const fee = cat === 'misc' ? undefined : findFeeCategory(cat);
  if (fee) return fee.label;
  switch (cat) {
    case 'misc':        return 'Other Income';
    case 'sale':        return 'Sales';
    case 'fee_refund':  return 'Fee Refunds';
    default:            return cat ? humanizeCategory(cat) : 'Unspecified';
  }
};

/** Returns background and text color for an income category */
export const getIncomeCategoryColor = (
  cat: string
): { bg: string; text: string } => {
  switch (cat) {
    case 'student_fee': return { bg: '#E0E7FF', text: '#4338CA' };
    case 'bus_fee':     return { bg: '#FEF3C7', text: '#B45309' };
    case 'hostel_fee':  return { bg: '#FCE7F3', text: '#BE185D' };
    case 'misc':        return { bg: '#E0F2FE', text: '#0369A1' };
    default:            return { bg: '#F1F5F9', text: '#475569' };
  }
};

/** Returns human-readable label for an expense category */
export const getExpenseCategoryLabel = (cat: string): string => {
  switch (cat) {
    case 'salary':          return 'Staff Salary';
    case 'bus_fuel':        return 'Bus Diesel & Fuel';
    case 'bus_maintenance': return 'Bus Repairs & Service';
    case 'bus_expense':     return 'Transport / Fleet';
    case 'hostel_expense':  return 'Hostel Mess & Ops';
    case 'utility':         return 'Utilities & Bills';
    case 'maintenance':     return 'Campus Maintenance';
    case 'other':           return 'Other Expense';
    default:
      if (cat?.startsWith('opt_')) return findExpenseCategory(cat)?.label ?? 'Other Expense';
      return cat ? humanizeCategory(cat) : 'Unspecified';
  }
};

/** Returns background and text color for an expense category */
export const getExpenseCategoryColor = (
  cat: string
): { bg: string; text: string } => {
  switch (cat) {
    case 'salary':          return { bg: '#FEE2E2', text: '#991B1B' };
    case 'bus_fuel':        return { bg: '#FEF3C7', text: '#D97706' };
    case 'bus_maintenance': return { bg: '#FFEDD5', text: '#C2410C' };
    case 'bus_expense':     return { bg: '#FEF3C7', text: '#92400E' };
    case 'hostel_expense':  return { bg: '#FCE7F3', text: '#9D174D' };
    case 'utility':         return { bg: '#E0F2FE', text: '#075985' };
    case 'maintenance':     return { bg: '#171717', text: '#F4C430' };
    case 'other':           return { bg: '#F1F5F9', text: '#475569' };
    default:                return { bg: '#F1F5F9', text: '#475569' };
  }
};

const METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'Bank',
  cheque: 'Cheque',
  upi: 'UPI',
  cash: 'Cash',
  card: 'Card',
  online: 'Online',
  unknown: 'Not recorded',
};

export const paymentMethodLabel = (method: string): string => METHOD_LABELS[method] || humanizeCategory(method);

/** Money actually paid out so far: part-paid salaries count for the part paid,
 * and extra salary paid earlier is its own entry. */
type Payable = { status: string; amount: number; paidAmount?: number; advanceUsed?: number };
const ownAmount = (r: Payable) => Math.max(0, Math.round((r.amount - (r.advanceUsed || 0)) * 100) / 100);

export const expensePaidAmount = (r: Payable): number =>
  r.status === 'paid' ? ownAmount(r) : Math.min(r.paidAmount || 0, ownAmount(r));

/** Still to be paid, after part payments and any extra salary paid earlier. */
export const expenseLeftAmount = (r: Payable): number =>
  r.status === 'paid' ? 0 : Math.round((ownAmount(r) - expensePaidAmount(r)) * 100) / 100;

/** Sums the `amount` field of all paid records matching a category key */
export function getCategoryTotal<
  T extends { category: string; status: string; amount: number }
>(records: T[], category: string): number {
  return records
    .filter((r) => r.category === category && r.status === 'paid')
    .reduce((sum, r) => sum + r.amount, 0);
}
