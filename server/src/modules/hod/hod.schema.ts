import { z } from 'zod';
import { requiredText, text } from '../shared/utils/validation.js';

const count = (max: number) => z.coerce.number().int().min(0).max(max);

/**
 * Instructor fields are deliberately absent: they are set through
 * POST/PUT /courses/:id/assign, which verifies the faculty member belongs to
 * the institution. Department is resolved by the controller (HODs are pinned).
 */
export const CreateCourseSchema = z.object({
  code: requiredText(50),
  name: requiredText(200),
  semester: requiredText(50),
  department: text(255).optional(),
  batchYear: text(50).optional(),
  type: z.enum(['theory', 'practical_lab', 'elective', 'project']).optional(),
  credits: count(40).optional(),
  enrolledStudentsCount: count(100_000).optional(),
  totalPlannedHours: count(10_000).optional(),
  completedHours: count(10_000).optional(),
  syllabusProgressPct: count(100).optional(),
  labBatchesCount: count(1_000).optional(),
});

export const AssignInstructorSchema = z
  .object({
    facultyId: z.string().trim().max(100).optional(),
    instructorId: z.string().trim().max(100).optional(),
    facultyName: text(200).optional(),
    instructorName: text(200).optional(),
  })
  // An empty id is an explicit "unassign"; leaving the field out is an error.
  .refine((b) => b.facultyId !== undefined || b.instructorId !== undefined, {
    message: 'facultyId is required to assign instructor',
    path: ['facultyId'],
  })
  .transform((b) => ({
    facultyId: b.facultyId || b.instructorId || '',
    facultyName: b.facultyName || b.instructorName || undefined,
  }));

export const HallTicketStatusSchema = z.object({
  status: z.enum(['eligible', 'condonation_needed', 'detained']),
  note: text(2000).optional(),
  remarks: text(2000).optional(),
});

export const NoticeSchema = z.object({
  title: requiredText(300),
  content: requiredText(10_000),
  department: text(255).optional(),
  priority: z.enum(['normal', 'important', 'urgent']).optional(),
  targetAudience: z.enum(['all', 'faculty', 'students', 'parents', 'lab_assistants']).optional(),
});
