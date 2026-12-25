import type { MaterialCommunityIcons } from '@expo/vector-icons';

type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

/** Kinds of student fee, in the order they are offered and listed. */
export const FEE_CATEGORIES: { value: string; label: string; icon: IconName }[] = [
  { value: 'student_fee', label: 'School fees', icon: 'school-outline' },
  { value: 'uniform_fee', label: 'Uniform', icon: 'tshirt-crew-outline' },
  { value: 'books_fee', label: 'Books', icon: 'book-open-variant' },
  { value: 'exam_fee', label: 'Exam', icon: 'file-document-edit-outline' },
  { value: 'admission_fee', label: 'Admission', icon: 'account-plus-outline' },
  { value: 'bus_fee', label: 'Transport', icon: 'bus' },
  { value: 'hostel_fee', label: 'Hostel', icon: 'bed-outline' },
  // Saved as `misc`; receipts show it as `other_fee` so it is not mistaken for other income.
  { value: 'misc', label: 'Other', icon: 'dots-horizontal-circle-outline' },
];
