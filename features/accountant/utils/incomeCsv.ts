import type { IncomeRecord } from '../types/finance';
import { getIncomeCategoryLabel, paymentMethodLabel } from './financeUtils';

/**
 * Oldest first, one line per kind of fee: a receipt that paid two kinds takes
 * two lines, so both the Amount column and each type add up correctly.
 */
export function incomeCsvRows(records: IncomeRecord[]): (string | number)[][] {
  const lines = [...records]
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.receiptNo.localeCompare(b.receiptNo))
    .flatMap((r) =>
      (r.parts?.length ? r.parts : [{ category: r.category, title: r.title, amount: r.amount }]).map((p) => [
        r.paymentDate,
        r.receiptNo,
        r.payerName,
        r.rollNo || '',
        r.classSection || '',
        getIncomeCategoryLabel(p.category),
        p.title || r.title,
        r.online ? 'Online' : paymentMethodLabel(r.paymentMethod),
        p.amount,
        r.notes || '',
      ])
    );
  return [
    ['Date', 'Receipt no.', 'Received from', 'Admission no.', 'Class', 'Type', 'For', 'Method', 'Amount (INR)', 'Notes'],
    ...lines,
  ];
}
