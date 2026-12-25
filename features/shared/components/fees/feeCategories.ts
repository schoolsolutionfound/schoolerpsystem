import type { MaterialCommunityIcons } from '@expo/vector-icons';

type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

export interface FeeCategoryOption {
  value: string;
  label: string;
  icon: IconName;
  builtIn: boolean;
  /** Offered when adding a fee. Hidden ones still name the fees that use them. */
  active: boolean;
}

const builtIn = (value: string, label: string, icon: IconName): FeeCategoryOption => ({ value, label, icon, builtIn: true, active: true });

/** Kinds of student fee every school starts with, in the order they are offered and listed. */
export const FEE_CATEGORIES: FeeCategoryOption[] = [
  builtIn('student_fee', 'School fees', 'school-outline'),
  builtIn('uniform_fee', 'Uniform', 'tshirt-crew-outline'),
  builtIn('books_fee', 'Books', 'book-open-variant'),
  builtIn('exam_fee', 'Exam', 'file-document-edit-outline'),
  builtIn('admission_fee', 'Admission', 'account-plus-outline'),
  builtIn('bus_fee', 'Transport', 'bus'),
  builtIn('hostel_fee', 'Hostel', 'bed-outline'),
  // Saved as `misc`; receipts show it as `other_fee` so it is not mistaken for other income.
  builtIn('misc', 'Other', 'dots-horizontal-circle-outline'),
];

/** This school's categories: the built-in ones until its own list has loaded. */
let categories = FEE_CATEGORIES;
const listeners = new Set<() => void>();

// Plain data, no app packages: the backend's tests load this file with only the server's packages installed.
export const getFeeCategories = () => categories;
export function onFeeCategoriesChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setFeeCategories(rows: { key: string; label: string; builtIn: boolean; active: boolean }[]) {
  categories = rows.map((r) => ({
    value: r.key,
    label: r.label,
    icon: FEE_CATEGORIES.find((c) => c.value === r.key)?.icon ?? 'tag-outline',
    builtIn: r.builtIn,
    active: r.active,
  }));
  listeners.forEach((notify) => notify());
}

export const findFeeCategory = (value: string): FeeCategoryOption | undefined =>
  categories.find((c) => c.value === value);
