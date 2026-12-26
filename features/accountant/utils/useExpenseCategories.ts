import { useEffect, useSyncExternalStore } from 'react';
import { fetchExpenseCategoriesApi } from '../../../api/accounts';
import { getExpenseCategories, setExpenseCategories, subscribeExpenseCategories } from './expenseCategories';

export const useLoadedExpenseCategories = () => useSyncExternalStore(subscribeExpenseCategories, getExpenseCategories, getExpenseCategories);

export function useExpenseCategories() {
  const rows = useLoadedExpenseCategories();
  useEffect(() => {
    // On failure the last known list stays, which is enough to keep working.
    fetchExpenseCategoriesApi().then(setExpenseCategories).catch(() => undefined);
  }, []);
  return rows;
}
