import { describe, expect, it } from 'vitest';
import { FEE_CATEGORIES } from '../../../../../features/shared/components/fees/feeCategories';
import { BUILT_IN_FEE_CATEGORIES, findSameName, mergeFeeCategories } from '../feeCategories.js';
import { FeeCategoryPatchSchema } from '../accounts.schema.js';

describe('fee categories', () => {
  it('has the same built-in ones on the server and in the app', () => {
    expect(BUILT_IN_FEE_CATEGORIES).toEqual(FEE_CATEGORIES.map((c) => ({ key: c.value, label: c.label })));
  });

  it('adds the school’s own before "Other" and applies its changes', () => {
    const list = mergeFeeCategories([
      { key: 'hostel_fee', label: 'Boarding', active: false },
      { key: 'custom_1', label: 'Sports', active: true },
      { key: 'misc', label: 'Changed', active: false },
    ]);
    expect(list.find((c) => c.key === 'hostel_fee')).toEqual({ key: 'hostel_fee', label: 'Boarding', builtIn: true, active: false });
    expect(list.slice(-2)).toEqual([
      { key: 'custom_1', label: 'Sports', builtIn: false, active: true },
      { key: 'misc', label: 'Other', builtIn: true, active: true },
    ]);
  });

  it('spots a name that is already taken', () => {
    const list = mergeFeeCategories([]);
    expect(findSameName(list, '  school   FEES ')?.key).toBe('student_fee');
    expect(findSameName(list, 'School fees', 'student_fee')).toBeUndefined();
    expect(findSameName(list, 'Sports')).toBeUndefined();
  });

  it('needs something to change', () => {
    expect(FeeCategoryPatchSchema.safeParse({}).success).toBe(false);
    expect(FeeCategoryPatchSchema.safeParse({ label: '  ' }).success).toBe(false);
    expect(FeeCategoryPatchSchema.parse({ label: ' Sports  day ' })).toEqual({ label: 'Sports day' });
  });
});
