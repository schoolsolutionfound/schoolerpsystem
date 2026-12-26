import type { ListOptionRow } from '../../../api/accounts';

/** Expense categories this school added in Settings. Kept free of app-only packages, because backend tests load it. */
let own: ListOptionRow[] = [];
const listeners = new Set<() => void>();

export const getExpenseCategories = () => own;

export function subscribeExpenseCategories(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setExpenseCategories(rows: ListOptionRow[]) {
  own = rows;
  listeners.forEach((notify) => notify());
}

export const findExpenseCategory = (key: string) => own.find((c) => c.key === key);
