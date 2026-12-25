import { useEffect } from 'react';
import { fetchFeeCategoriesApi } from '../../../../api/accounts';
import { setFeeCategories, useFeeCategoryStore, type FeeCategoryOption } from './feeCategories';

/** This school's fee categories, loaded again each time the screen opens. */
export function useFeeCategories(): FeeCategoryOption[] {
  const categories = useFeeCategoryStore((s) => s.categories);
  useEffect(() => {
    // On failure the last known list stays, which is enough to keep working.
    fetchFeeCategoriesApi().then(setFeeCategories).catch(() => undefined);
  }, []);
  return categories;
}
