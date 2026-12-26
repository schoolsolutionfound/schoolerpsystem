import { z } from 'zod';
import { idList, stringList, text } from '../shared/utils/validation.js';

const amount = z.coerce.number().positive('amount must be greater than 0').max(999999999);
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const optionalDate = (field: string) => z.string().regex(dateRegex, `${field} must be YYYY-MM-DD`);
const money = z.coerce.number().min(0).max(999999999);

const InstallmentSchema = z.object({
  label: z.string().trim().min(1, 'label is required').max(100),
  amount,
  dueDate: optionalDate('dueDate').nullable().optional(),
});

// No defaults here: an update must only touch the fields it sends.
const FeeFields = z.object({
  classSectionId: z.string().max(100).nullable().optional(),
  // When set, the fee applies to this single student instead of the class.
  studentId: z.string().max(100).nullable().optional(),
  title: z.string().min(1, 'title is required').max(255),
  category: z.string().max(50),
  amount,
  term: z.string().max(100).nullable(),
  academicYear: z.string().max(20).nullable(),
  dueDate: optionalDate('dueDate').nullable(),
  status: z.enum(['active', 'inactive', 'archived']),
  lateFeeType: z.enum(['none', 'flat', 'per_day']),
  lateFeeAmount: money,
  lateFeeGraceDays: z.coerce.number().int().min(0).max(365),
  lateFeeCap: money.nullable(),
  installments: z.array(InstallmentSchema).min(1).max(24),
  createdBy: z.string().optional(),
});

const lateFeeRuleIsComplete = (v: { lateFeeType?: string; lateFeeAmount?: number }) =>
  !v.lateFeeType || v.lateFeeType === 'none' || (v.lateFeeAmount ?? 0) > 0;
const lateFeeMessage = { message: 'lateFeeAmount must be greater than 0 when a late fee is set', path: ['lateFeeAmount'] };

export const CreateFeeSchema = FeeFields.partial()
  .extend({
    title: FeeFields.shape.title,
    amount,
    category: FeeFields.shape.category.optional().default('student_fee'),
    status: FeeFields.shape.status.optional().default('active'),
    lateFeeType: FeeFields.shape.lateFeeType.optional().default('none'),
  })
  .refine(lateFeeRuleIsComplete, lateFeeMessage);

export const UpdateFeeSchema = FeeFields.partial().refine(lateFeeRuleIsComplete, lateFeeMessage);

export const CreateFeePaymentSchema = z
  .object({
    studentId: z.string().min(1, 'studentId is required').max(100),
    // Pay these charges (statement row ids), oldest due first...
    chargeIds: idList(50).optional(),
    // Needed to collect more than is due; the extra is kept as an advance.
    allowExcess: z.boolean().optional(),
    // ...or this fee's charges (older app builds)...
    feeStructureId: z.string().min(1).max(100).optional(),
    // ...or, with neither, the student's oldest open charges.
    amount,
    paymentMethod: z.enum(['upi', 'cash', 'card', 'bank_transfer', 'cheque', 'online']).optional().default('cash'),
    paymentDate: optionalDate('paymentDate').optional(),
    // Only completed collections are recorded; kept for older app builds.
    status: z.literal('paid').optional(),
    notes: z.string().max(1000).optional(),
    createdBy: z.string().optional(),
  });

// Amount and status are accepted only so older app builds can resend them
// unchanged; the service refuses any real change (cancel and re-issue instead).
export const UpdateFeePaymentSchema = z.object({
  amount: amount.optional(),
  status: z.string().max(20).optional(),
  paymentMethod: z.enum(['upi', 'cash', 'card', 'bank_transfer', 'cheque', 'online']).optional(),
  paymentDate: optionalDate('paymentDate').optional(),
  notes: z.string().max(1000).optional(),
});

export const CreateExpenseSchema = z.object({
  title: z.string().min(1, 'title is required').max(255),
  category: z
    .union([
      z.enum(['salary', 'bus_fuel', 'bus_maintenance', 'bus_expense', 'hostel_expense', 'utility', 'maintenance', 'other']),
      // A category the school added in Settings.
      z.string().regex(/^opt_[0-9a-f]{12}$/, 'category is not valid'),
    ])
    .optional()
    .default('other'),
  payeeName: z.string().min(1, 'payeeName is required').max(255),
  employeeId: z.string().max(100).optional(),
  designation: z.string().max(100).optional(),
  department: z.string().max(100).optional(),
  vehicleNo: z.string().max(50).optional(),
  amount,
  paymentMethod: z.enum(['upi', 'cash', 'card', 'bank_transfer', 'cheque']).optional().default('bank_transfer'),
  paymentDate: z.string().regex(dateRegex, 'paymentDate must be YYYY-MM-DD').optional(),
  status: z.enum(['pending', 'paid', 'overdue']).optional().default('paid'),
  notes: z.string().max(1000).optional(),
  createdBy: z.string().optional(),
});

export const UpdateExpenseSchema = CreateExpenseSchema.partial();

// --- POST /admin/users (institution-side user creation) ---

const phoneLike = z
  .string()
  .trim()
  .max(20)
  .refine((v) => v === '' || /^\+?[\d\s-]{7,20}$/.test(v), {
    message: 'must be 7-20 digits (may include +, spaces or dashes)',
  });

// Role is a plain string here — allowed values depend on institution type
// (school vs college) and are validated in admin.service.createUser against
// SCHOOL_ROLES / COLLEGE_ROLES. Password strength is enforced there too via
// validatePasswordStrength (shared policy with change-password).
export const CreateUserSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(100),
  email: z.string().trim().email('Invalid email address').max(255),
  role: z.string().trim().min(1, 'Role is required').max(50),
  roles: z.array(z.string().trim().min(1).max(50)).max(10).optional(),
  phone: phoneLike.optional(),
  parentPhone: phoneLike.optional(),
  employeeId: z.string().trim().max(100).optional(),
  rollNoOrUSN: z.string().trim().max(100).optional(),
  department: z.string().trim().max(100).optional(),
  academicYear: z.string().trim().max(100).optional(),
  section: z.string().trim().max(100).optional(),
  title: z.string().trim().max(100).optional(),
  password: z.string().max(100).optional(),
  // Overridden from the authenticated session in createUserHandler.
  institutionCode: z.string().trim().max(50).optional(),
  institutionName: z.string().trim().max(150).optional(),
  institutionType: z.enum(['school', 'college']).optional(),
  address: z.string().trim().max(255).optional(),
  city: z.string().trim().max(100).optional(),
  pincode: z.string().trim().max(10).optional(),
  alternatePhone: phoneLike.optional(),
  occupation: z.string().trim().max(100).optional(),
  emergencyContact: phoneLike.optional(),
  preferredLanguage: z.string().trim().max(30).optional(),
  vehicleNumber: z.string().trim().max(20).optional(),
  licenseNumber: z.string().trim().max(30).optional(),
  /** driver only — bus vehicle assigned at account creation */
  vehicleId: z.string().trim().min(1).max(100).optional(),
  /** parent only — Father | Mother | Guardian */
  relation: z.string().trim().max(20).optional(),
  /** admission_officer only — quota category name (e.g. "Management Quota") */
  categoryName: z.string().trim().max(100).optional(),
  /** admission_officer only — seats available under the category */
  seats: z.number().int().min(0).max(1000000).optional(),
  /** admission_officer only — already-created classes (school) / departments (college) */
  classSections: z.array(z.string().trim().min(1).max(150)).max(50).optional(),
  /** admission_officer only — assigned fee structures (class + amount) */
  feeStructureIds: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  /** parent only — at least one student, keyed by student id */
  children: z
    .array(
      z.object({
        studentId: z.string().trim().min(1).max(100),
        name: z.string().trim().max(100).optional(),
        relationship: z.string().trim().max(50).optional(),
        permissions: z.array(z.string().trim().max(50)).max(20).optional(),
      })
    )
    .max(20)
    .optional(),
  notificationPrefs: z
    .object({
      pushEnabled: z.boolean().optional(),
      disabledTypes: z.array(z.string().trim().max(50)).max(50).optional(),
    })
    .optional(),
});

/** Parent added from inside a student's details. */
export const AddStudentParentSchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(255),
  phone: phoneLike.optional(),
  relation: z.string().trim().min(1).max(20),
  password: z.string().trim().max(100).optional(),
});

export type CreateUserInput = z.infer<typeof CreateUserSchema>;

// --- POST /admin/bulk-create (CSV bulk import: one role per request) ---

// Per-row shape is intentionally loose: the service validates each row and
// reports `errors: [{ row, message }]`, so one malformed CSV cell must not
// reject the whole upload.
export const BulkCreateRecordSchema = z.object({
  firstName: z.string().trim().max(100).optional().default(''),
  lastName: z.string().trim().max(100).optional().default(''),
  email: z.string().trim().toLowerCase().max(255).optional().default(''),
  phone: z.string().trim().max(30).optional(),
  password: z.string().max(100).optional(),
  rollNoOrUSN: z.string().trim().max(100).optional(),
  department: z.string().trim().max(100).optional(),
  academicYear: z.string().trim().max(100).optional(),
  section: z.string().trim().max(100).optional(),
  employeeId: z.string().trim().max(100).optional(),
  /** parent only — Father | Mother | Guardian */
  relation: z.string().trim().max(20).optional(),
  /** parent only — student email addresses to link */
  childEmails: z.array(z.string().trim().toLowerCase().max(255)).max(20).optional(),
  /** admission_officer only */
  categoryName: z.string().trim().max(100).optional(),
  /** admission_officer only */
  seats: z.coerce.number().int().min(0).max(1000000).optional(),
});

export const BulkCreateUsersSchema = z.object({
  role: z.string().trim().min(1).max(50),
  records: z.array(BulkCreateRecordSchema).min(1, 'At least one record is required').max(500),
});

export type BulkCreateRecordInput = z.infer<typeof BulkCreateRecordSchema>;

// ── Bodies that were previously passed to services unvalidated ──────────────
// Fields mirror what each service reads; unknown keys are stripped.

/** Optional email: '' is allowed (no change), anything else must be an email. */
const optionalEmail = z
  .string()
  .trim()
  .max(255)
  .refine((v) => v === '' || z.string().email().safeParse(v).success, 'must be a valid email address')
  .optional();

const classSubjects = z.record(z.string().max(255), stringList(200, 255));

export const UpdateInstitutionConfigSchema = z.object({
  departments: stringList().optional(),
  academicYears: stringList().optional(),
  yearsOfStudy: stringList().optional(),
  courses: stringList().optional(),
  sections: stringList().optional(),
  classSubjects: classSubjects.optional(),
  // Shapes are owned by the service/academicStructure; only bound the size here.
  terms: z.array(z.unknown()).max(500).optional(),
  blockedDates: z.array(z.unknown()).max(2000).optional(),
  defaultTempPassword: z.string().max(128).optional(),
  maintenanceEnabled: z.boolean().optional(),
  maintenanceMinVersion: text(50).optional(),
  timezone: z.string().max(100).optional(),
  clearStructure: z.boolean().optional(),
});

export const UpdateStudentSchema = z.object({
  firstName: text(100).optional(),
  lastName: text(100).optional(),
  email: optionalEmail,
  rollNoOrUSN: text(100).optional(),
  department: text(255).optional(),
  academicYear: text(50).optional(),
  section: text(100).optional(),
  phone: text(20).optional(),
  parentPhone: text(20).optional(),
  dob: text(20).optional(),
  gender: text(20).optional(),
  admissionNo: text(100).optional(),
  admissionDate: text(20).optional(),
  sessionId: text(100).optional(),
  tenthPercentage: text(10).optional(),
  twelfthPercentage: text(10).optional(),
});

export const UpdateTeacherSchema = z.object({
  firstName: text(100).optional(),
  lastName: text(100).optional(),
  email: optionalEmail,
  employeeId: text(100).optional(),
  department: text(255).optional(),
  phone: text(20).optional(),
  dob: text(20).optional(),
  gender: text(20).optional(),
  designation: text(100).optional(),
  employmentType: text(50).optional(),
  joiningDate: text(20).optional(),
  classSection: z
    .object({
      department: text(255),
      academicYear: text(50),
      section: text(100),
    })
    .optional(),
  program: text(255).optional(),
  semester: text(50).optional(),
});

export const UpdateUserSchema = z.object({
  fullName: text(200).optional(),
  email: optionalEmail,
  role: z.string().trim().max(50).optional(),
  roles: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  phone: text(20).optional(),
  parentPhone: text(20).optional(),
  employeeId: text(100).optional(),
  rollNoOrUSN: text(100).optional(),
  department: text(255).optional(),
  title: text(200).optional(),
});

export const PromoteStudentsSchema = z.object({
  studentIds: idList(),
  targetClassSectionId: z.string().min(1, 'targetClassSectionId is required').max(100),
  academicYear: text(50).optional().default(''),
});

export const GraduateStudentsSchema = z.object({
  studentIds: idList(),
});
