import { useEffect, useSyncExternalStore } from 'react';
import { fetchIncomeCategoriesApi } from '../../../api/accounts';
import { getIncomeCategories, setIncomeCategories, subscribeIncomeCategories } from './incomeCategories';

export const useLoadedIncomeCategories = () => useSyncExternalStore(subscribeIncomeCategories, getIncomeCategories, getIncomeCategories);

export function useIncomeCategories() {
  const rows = useLoadedIncomeCategories();
  useEffect(() => {
    // On failure the last known list stays, which is enough to keep working.
    fetchIncomeCategoriesApi().then(setIncomeCategories).catch(() => undefined);
  }, []);
  return rows;
}
