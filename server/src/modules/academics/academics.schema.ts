import { z } from 'zod';

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const CreateClassSectionSchema = z.object({
  name: z.string().min(1, 'Class/section name is required').max(200),
  department: z.string().max(200).optional().default(''),
  academicYear: z.string().max(100).optional().default(''),
  section: z.string().max(50).optional().default(''),
  classTeacherId: z.string().max(100).optional().default(''),
});

export const UpdateClassSectionSchema = CreateClassSectionSchema.partial();

// ---------- Academic Sessions ----------

export const CreateAcademicSessionSchema = z.object({
  name: z.string().min(1, 'Academic year name is required').max(100),
  startDate: z
    .string()
    .optional()
    .default('')
    .refine((v) => v === '' || dateRegex.test(v), 'startDate must be YYYY-MM-DD'),
  endDate: z
    .string()
    .optional()
    .default('')
    .refine((v) => v === '' || dateRegex.test(v), 'endDate must be YYYY-MM-DD'),
});

export const UpdateAcademicSessionSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  startDate: z.string().regex(dateRegex).optional(),
  endDate: z.string().regex(dateRegex).optional(),
});

export type CreateAcademicSessionInput = z.infer<typeof CreateAcademicSessionSchema>;
export type UpdateAcademicSessionInput = z.infer<typeof UpdateAcademicSessionSchema>;

export const CreateSubjectSchema = z.object({
  name: z.string().min(1, 'Subject name is required').max(200),
  code: z.string().max(50).optional().default(''),
});

export const CreateSubjectTeacherSchema = z.object({
  classSectionId: z.string().min(1, 'classSectionId is required').max(100),
  subjectId: z.string().min(1, 'subjectId is required').max(100),
  teacherId: z.string().min(1, 'teacherId is required').max(100),
});

export const UpdateSubjectTeacherSchema = z.object({
  teacherId: z.string().min(1, 'teacherId is required').max(100),
});

export const CreatePeriodSchema = z.object({
  label: z.string().min(1, 'Period label is required').max(100),
  startTime: z.string().regex(timeRegex, 'startTime must be in HH:MM 24h format'),
  endTime: z.string().regex(timeRegex, 'endTime must be in HH:MM 24h format'),
  sortOrder: z.number().int().min(0).max(100).optional().default(0),
});

export const UpdateInstitutionTermsSchema = z.object({
  academicYear: z.string().min(1, 'Academic year is required').max(100),
  terms: z.array(z.string().min(1).max(100)).max(12, 'At most 12 terms per academic year'),
});

export const UpdateHolidayCalendarSchema = z.object({
  blockedDates: z
    .array(
      z.object({
        date: z.string().regex(dateRegex, 'date must be in YYYY-MM-DD format'),
        reason: z.string().max(200).default(''),
      })
    )
    .max(365, 'At most 365 blocked dates'),
});

export type CreateClassSectionInput = z.infer<typeof CreateClassSectionSchema>;
export type UpdateClassSectionInput = z.infer<typeof UpdateClassSectionSchema>;
export type CreateSubjectInput = z.infer<typeof CreateSubjectSchema>;
export type CreateSubjectTeacherInput = z.infer<typeof CreateSubjectTeacherSchema>;
export type CreatePeriodInput = z.infer<typeof CreatePeriodSchema>;
export type UpdateInstitutionTermsInput = z.infer<typeof UpdateInstitutionTermsSchema>;
export type UpdateHolidayCalendarInput = z.infer<typeof UpdateHolidayCalendarSchema>;

export const TimetableSlotInputSchema = z.object({
  subjectId: z.string().min(1).max(100),
  teacherId: z.string().min(1).max(100),
  periodId: z.string().min(1).max(100),
  dayOfWeek: z.number().int().min(0).max(6, 'dayOfWeek must be 0 (Sun) – 6 (Sat)'),
  room: z.string().max(100).optional().default(''),
});

export const CreateTimetableSchema = z.object({
  classSectionId: z.string().min(1, 'classSectionId is required').max(100),
  academicYear: z.string().max(100).optional().default(''),
  term: z.string().max(100).optional().default(''),
  effectiveFrom: z.string().regex(dateRegex, 'effectiveFrom must be in YYYY-MM-DD format'),
  slots: z.array(TimetableSlotInputSchema).max(500, 'At most 500 timetable slots per version'),
});

export type TimetableSlotInput = z.infer<typeof TimetableSlotInputSchema>;
export type CreateTimetableInput = z.infer<typeof CreateTimetableSchema>;

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'] as const;

export const AttendanceEntryInputSchema = z.object({
  studentId: z.string().min(1).max(100),
  attendanceStatus: z.enum(ATTENDANCE_STATUSES),
  remarks: z.string().max(300).optional().default(''),
});

export const MarkAttendanceSchema = z.object({
  timetableSlotId: z.string().min(1, 'timetableSlotId is required').max(100),
  date: z.string().regex(dateRegex, 'date must be in YYYY-MM-DD format'),
  entries: z.array(AttendanceEntryInputSchema).max(2000, 'At most 2000 attendance entries per class'),
});

export type AttendanceEntryInput = z.infer<typeof AttendanceEntryInputSchema>;
export type MarkAttendanceInput = z.infer<typeof MarkAttendanceSchema>;

// ---------- Marks / Exams ----------

export const EXAM_STATUSES = ['draft', 'published', 'locked'] as const;

export const CreateExamSchema = z.object({
  name: z.string().min(1, 'Exam name is required').max(200),
  term: z.string().max(100).optional().default(''),
  academicYear: z.string().max(50).optional().default(''),
  startDate: z.string().regex(dateRegex, 'startDate must be YYYY-MM-DD').optional(),
  endDate: z.string().regex(dateRegex, 'endDate must be YYYY-MM-DD').optional(),
  subjects: z
    .array(
      z.object({
        subjectId: z.string().min(1).max(100),
        maxMarks: z.number().int().min(1).max(1000).default(100),
        passMarks: z.number().int().min(0).max(1000).default(35),
      })
    )
    .min(1, 'At least one subject is required')
    .max(20),
});

export const UpdateExamSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  term: z.string().max(100).optional(),
  academicYear: z.string().max(50).optional(),
  startDate: z.string().regex(dateRegex).optional(),
  endDate: z.string().regex(dateRegex).optional(),
  status: z.enum(EXAM_STATUSES).optional(),
});

export const MarkEntryInputSchema = z.object({
  studentId: z.string().min(1).max(100),
  marksObtained: z.number().min(0).max(1000),
  grade: z.string().max(5).optional().default(''),
  remarks: z.string().max(300).optional().default(''),
});

export const SaveMarksSchema = z.object({
  examSubjectId: z.string().min(1, 'examSubjectId is required'),
  classSectionId: z.string().min(1, 'classSectionId is required'),
  entries: z.array(MarkEntryInputSchema).max(500),
});

export type CreateExamInput = z.infer<typeof CreateExamSchema>;
export type UpdateExamInput = z.infer<typeof UpdateExamSchema>;
export type MarkEntryInput = z.infer<typeof MarkEntryInputSchema>;
export type SaveMarksInput = z.infer<typeof SaveMarksSchema>;

// ---------- Homework ----------

export const HOMEWORK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

// Files are uploaded to storage by the app; only their links are saved here.
const HomeworkAttachmentsSchema = z
  .array(z.object({
    name: z.string().min(1).max(200),
    url: z.string().url().max(2000).startsWith('https://', 'Attachment links must use https'),
  }))
  .max(10, 'Homework can have at most 10 attachments');

export const CreateHomeworkSchema = z.object({
  classSectionId: z.string().min(1, 'classSectionId is required').max(100),
  subjectId: z.string().min(1, 'subjectId is required').max(100),
  title: z.string().min(1, 'Title is required').max(300),
  description: z.string().max(5000).optional().default(''),
  dueDate: z.string().regex(dateRegex, 'dueDate must be YYYY-MM-DD'),
  priority: z.enum(HOMEWORK_PRIORITIES).optional().default('normal'),
  attachments: HomeworkAttachmentsSchema.optional().default([]),
});

export const UpdateHomeworkSchema = z.object({
  title: z.string().min(1).max(300).optional(),
  description: z.string().max(5000).optional(),
  dueDate: z.string().regex(dateRegex).optional(),
  priority: z.enum(HOMEWORK_PRIORITIES).optional(),
  attachments: HomeworkAttachmentsSchema.optional(),
  status: z.enum(['active', 'closed', 'archived']).optional(),
});

export const MarkHomeworkSubmittedSchema = z.object({
  studentIds: z.array(z.string().min(1).max(100)).min(1).max(500),
  submitted: z.boolean(),
});

export type CreateHomeworkInput = z.infer<typeof CreateHomeworkSchema>;
export type UpdateHomeworkInput = z.infer<typeof UpdateHomeworkSchema>;
