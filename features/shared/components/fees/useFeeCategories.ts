import { useEffect, useSyncExternalStore } from 'react';
import { fetchFeeCategoriesApi } from '../../../../api/accounts';
import { getFeeCategories, onFeeCategoriesChange, setFeeCategories, type FeeCategoryOption } from './feeCategories';

/** The list already loaded, kept up to date. */
export const useLoadedFeeCategories = (): FeeCategoryOption[] =>
  useSyncExternalStore(onFeeCategoriesChange, getFeeCategories, getFeeCategories);

/** This school's fee categories, loaded again each time the screen opens. */
export function useFeeCategories(): FeeCategoryOption[] {
  const categories = useLoadedFeeCategories();
  useEffect(() => {
    // On failure the last known list stays, which is enough to keep working.
    fetchFeeCategoriesApi().then(setFeeCategories).catch(() => undefined);
  }, []);
  return categories;
}
