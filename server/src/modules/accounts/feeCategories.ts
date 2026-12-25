/** Fee categories: the built-in ones plus what each school added, renamed or hid. */

export interface FeeCategory {
  key: string;
  label: string;
  builtIn: boolean;
  /** Offered when adding a fee. Hidden ones still name the fees that use them. */
  active: boolean;
}

/** Same keys and names as features/shared/components/fees/feeCategories.ts. */
export const BUILT_IN_FEE_CATEGORIES: { key: string; label: string }[] = [
  { key: 'student_fee', label: 'School fees' },
  { key: 'uniform_fee', label: 'Uniform' },
  { key: 'books_fee', label: 'Books' },
  { key: 'exam_fee', label: 'Exam' },
  { key: 'admission_fee', label: 'Admission' },
  { key: 'bus_fee', label: 'Transport' },
  { key: 'hostel_fee', label: 'Hostel' },
  { key: 'misc', label: 'Other' },
];

/** "Other" asks what the fee is for, so it must always be there under that name. */
export const FIXED_FEE_CATEGORY = 'misc';

export function mergeFeeCategories(rows: { key: string; label: string; active: boolean }[]): FeeCategory[] {
  const saved = new Map(rows.map((r) => [r.key, r]));
  const builtInKeys = new Set(BUILT_IN_FEE_CATEGORIES.map((c) => c.key));
  const builtIn = BUILT_IN_FEE_CATEGORIES.map((c) => {
    const own = c.key === FIXED_FEE_CATEGORY ? undefined : saved.get(c.key);
    return { key: c.key, label: own?.label ?? c.label, builtIn: true, active: own?.active ?? true };
  });
  const custom = rows
    .filter((r) => !builtInKeys.has(r.key))
    .map((r) => ({ key: r.key, label: r.label, builtIn: false, active: r.active }));
  // "Other" stays last.
  return [...builtIn.slice(0, -1), ...custom, builtIn[builtIn.length - 1]];
}

/** Another category already using this name, whatever the capitals or spacing. */
export function findSameName(list: FeeCategory[], label: string, exceptKey?: string): FeeCategory | undefined {
  const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
  return list.find((c) => c.key !== exceptKey && norm(c.label) === norm(label));
}
