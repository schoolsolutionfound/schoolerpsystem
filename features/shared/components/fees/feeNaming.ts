import { FEE_CATEGORIES } from './feeCategories';

/** "2026-27" for a day between April 2026 and March 2027. */
export function academicYearOf(date: Date = new Date(), offset = 0): string {
  const start = (date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1) + offset;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/**
 * Names a fee from its type, term and year, e.g. "School fees Term 1 2026-27".
 * Type "Other" says nothing by itself, so it uses what the user typed.
 */
export function feeTitle(fee: { category: string; customName: string; term: string; academicYear: string }): string {
  const name = fee.category === 'misc' ? fee.customName.trim() : FEE_CATEGORIES.find((c) => c.value === fee.category)?.label || 'Fee';
  if (!name) return '';
  return [name, fee.term.trim(), fee.academicYear.trim()].filter((part, i) => part && (i === 0 || !name.includes(part))).join(' ');
}

const PAYMENT_LABELS = ['Full payment', 'Partial payment', 'Advance payment'];

/** Choices for what a payment is called; `rows` is how many the fee is split into. */
export function paymentLabels(rows: number): string[] {
  return [...PAYMENT_LABELS, ...Array.from({ length: Math.max(rows, 4) }, (_, i) => `Installment ${i + 1}`)];
}
