import { z } from 'zod';
import { requiredText, text } from '../shared/utils/validation.js';

/** A real calendar date, so 2026-02-31 is a 400 here instead of a database error. */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'is not a valid date');

const endNotBeforeStart = (b: { startDate: string; endDate: string }) => b.endDate >= b.startDate;
const endNotBeforeStartError = { message: 'must be on or after startDate', path: ['endDate'] };

export const CalendarEventSchema = z
  .object({
    title: requiredText(300),
    type: z.enum(['academic', 'exam', 'symposium', 'workshop', 'cultural', 'holiday', 'faculty_dev']),
    scope: z.enum(['institution', 'department']),
    department: text(200).optional(),
    startDate: isoDate,
    endDate: isoDate,
    time: text(100).optional(),
    venue: requiredText(300),
    organizer: text(300).optional(),
    description: text(5000).optional(),
  })
  .refine(endNotBeforeStart, endNotBeforeStartError);

export const ApplyLeaveSchema = z
  .object({
    leaveType: z.enum(['casual', 'medical', 'earned', 'duty', 'other']),
    startDate: isoDate,
    endDate: isoDate,
    reason: requiredText(2000),
  })
  .refine(endNotBeforeStart, endNotBeforeStartError);

export const DecideLeaveSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    remarks: text(2000).optional(),
  })
  .refine((b) => b.decision === 'approved' || Boolean(b.remarks?.trim()), {
    message: 'is required when rejecting a leave request',
    path: ['remarks'],
  });

export const CreateDocumentRequestSchema = z.object({
  documentType: z.enum([
    'marks_card',
    'hall_ticket',
    'transfer_certificate',
    'study_certificate',
    'conduct_certificate',
    'fee_clearance',
    'migration_certificate',
    'custom',
  ]),
  purpose: requiredText(500),
  copiesCount: z.coerce.number().int().min(1).max(20),
  urgency: z.enum(['normal', 'urgent']).default('normal'),
  studentRemarks: text(2000).optional(),
});

export const ProcessDocumentSchema = z.object({
  pickupLocation: requiredText(300),
  remarks: text(2000).optional(),
});

export const QueryDocumentSchema = z.object({ queryText: requiredText(2000) });

export const CreateCycleSchema = z
  .object({
    title: requiredText(300),
    academicYear: text(50).default(''),
    semester: text(100).default(''),
    scope: z.enum(['both', 'faculty_only', 'college_only']),
    targetDepartments: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
    startDate: isoDate,
    endDate: isoDate,
    description: text(5000).optional(),
  })
  .refine(endNotBeforeStart, endNotBeforeStartError);

export const CycleStatusSchema = z.object({ status: z.enum(['active', 'closed']) });

const star = z.number().int().min(1).max(5);

const reviewCommon = {
  cycleId: requiredText(100),
  isAnonymous: z.boolean().default(true),
  complaintText: text(5000).optional(),
};

export const FacultyReviewSchema = z.object({
  ...reviewCommon,
  facultyId: requiredText(100),
  subjectName: requiredText(200),
  ratings: z.object({
    subjectKnowledge: star,
    teachingClarity: star,
    punctuality: star,
    doubtResolution: star,
    courseCoverage: star,
  }),
  strengths: text(2000).optional(),
  areasOfImprovement: text(2000).optional(),
  generalComments: text(2000).optional(),
});

export const CollegeReviewSchema = z.object({
  ...reviewCommon,
  ratings: z.object({
    infrastructureLabs: star,
    libraryResources: star,
    canteenCleanliness: star,
    sportsExtracurriculars: star,
    adminStudentSupport: star,
    placementsTraining: star,
  }),
  campusHighlights: text(2000).optional(),
  improvementSuggestions: text(2000).optional(),
});

export const ActionNoteSchema = z.object({ actionNote: requiredText(2000) });

export const CreateTransferSchema = z.object({
  timetableSlotId: requiredText(100),
  date: isoDate,
  toTeacherId: requiredText(100),
  reason: text(1000).optional(),
});

export const RespondTransferSchema = z.object({ status: z.enum(['accepted', 'rejected']) });
