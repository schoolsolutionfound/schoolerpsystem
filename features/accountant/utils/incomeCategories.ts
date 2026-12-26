import type { ListOptionRow } from '../../../api/accounts';

/** Income categories this school added in Settings. Kept free of app-only packages, because backend tests load it. */
let own: ListOptionRow[] = [];
const listeners = new Set<() => void>();

export const getIncomeCategories = () => own;

export function subscribeIncomeCategories(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setIncomeCategories(rows: ListOptionRow[]) {
  own = rows;
  listeners.forEach((notify) => notify());
}

export const findIncomeCategory = (key: string) => own.find((c) => c.key === key);
